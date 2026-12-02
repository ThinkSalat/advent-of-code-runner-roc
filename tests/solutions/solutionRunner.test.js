import { beforeEach, describe, jest, test } from '@jest/globals';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import {
  RocNotFoundError,
  SolutionWorkerEmptyInputError,
  UserSolutionAnswerInvalidError,
  UserSolutionBuildError,
  UserSolutionFileNotFoundError,
  UserSolutionThrewError,
} from '../../src/errors/solutionWorkerErrors.js';
import { mockConfig, mockLogger } from '../mocks.js';

// setup mocks.
const { getConfigValue } = mockConfig();
const loggerMock = mockLogger();
jest.unstable_mockModule('fs-extra/esm', () => ({
  pathExists: jest.fn(),
  ensureDir: jest.fn(),
  outputFile: jest.fn(),
  remove: jest.fn(),
}));
jest.unstable_mockModule('node:child_process', () => ({ spawn: jest.fn() }));

const { spawn } = await import('node:child_process');
const { pathExists, ensureDir, outputFile, remove } = await import(
  'fs-extra/esm'
);
const {
  execute,
  buildSolution,
  createEntrySource,
  getModuleName,
  getSolutionFileName,
  getEntryFileName,
  getBinaryFileName,
  parseProgramOutput,
  assertLevelIsValid,
  runProcess,
} = await import('../../src/solutions/solutionRunner.js');

const config = {
  'paths.solutionsDir': 'src-dir',
  'paths.buildDir': 'build-dir',
  'roc.command': 'roc',
  'roc.opt': 'speed',
  'roc.platform': 'PLATFORM-URL',
  'aoc.validation.levels': [1, 2],
};

/**
 * Returns a fake child process which emits the given output then closes.
 */
const fakeChild = ({ stdout = '', stderr = '', code = 0, error } = {}) => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stdout.setEncoding = jest.fn();
  child.stderr = new EventEmitter();
  child.stderr.setEncoding = jest.fn();
  // emit once the runner has attached its listeners and written the input.
  const emit = () => {
    if (error) {
      child.emit('error', error);
      return;
    }
    if (stdout) child.stdout.emit('data', stdout);
    if (stderr) child.stderr.emit('data', stderr);
    child.emit('close', code, null);
  };
  child.stdin = { on: jest.fn(), end: jest.fn(() => setImmediate(emit)) };
  return child;
};

describe('solutionRunner', () => {
  const origEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    getConfigValue.mockImplementation((key) => config[key]);
    process.env = { ...origEnv };
  });

  afterAll(() => {
    process.env = origEnv;
  });

  describe('getModuleName()', () => {
    test.each([
      [1, 'Day01'],
      [12, 'Day12'],
      [25, 'Day25'],
    ])('day %s is %s', (day, expected) => {
      expect(getModuleName(day)).toBe(expected);
    });
  });

  describe('getSolutionFileName()', () => {
    test('returns module file in solutions dir', () => {
      expect(getSolutionFileName(1)).toBe(join('src-dir', 'Day01.roc'));
      expect(getSolutionFileName(12)).toBe(join('src-dir', 'Day12.roc'));
    });
  });

  describe('getEntryFileName()', () => {
    test('returns hidden file next to the solution', () => {
      expect(getEntryFileName(3, 2)).toBe(join('src-dir', '.aocr-Day03-2.roc'));
    });
  });

  describe('getBinaryFileName()', () => {
    test('adds .exe on windows', () => {
      expect(getBinaryFileName(3, 1, 'win32')).toBe(
        join('build-dir', 'Day03-1.exe')
      );
    });

    test.each(['linux', 'darwin'])('no extension on %s', (platformName) => {
      expect(getBinaryFileName(3, 2, platformName)).toBe(
        join('build-dir', 'Day03-2')
      );
    });
  });

  describe('assertLevelIsValid()', () => {
    test.each([1, 2])('does not throw for level %s', (level) => {
      expect(() => assertLevelIsValid(level)).not.toThrow();
    });

    test.each([0, 3, '1', null])('throws for level %s', (level) => {
      expect(() => assertLevelIsValid(level)).toThrow();
    });
  });

  describe('createEntrySource()', () => {
    test.each([
      [1, 'level_one'],
      [2, 'level_two'],
    ])('level %s calls %s of the days module', (level, functionName) => {
      const source = createEntrySource(4, level);
      expect(source).toContain('pf: platform "PLATFORM-URL"');
      expect(source).toContain('import Day04');
      expect(source).toContain(`Day04.${functionName}(input).to_str()`);
    });

    test('prints the runtime before the answer', () => {
      const source = createEntrySource(4, 1);
      expect(source).toContain(
        // eslint-disable-next-line no-template-curly-in-string
        'Stdout.line!("aocr-runtime-ns:${runtime.to_nanos().to_str()}")?'
      );
      expect(source.indexOf('aocr-runtime-ns:')).toBeLessThan(
        source.indexOf('Stdout.line!(answer)')
      );
    });
  });

  describe('parseProgramOutput()', () => {
    test.each([
      ['aocr-runtime-ns:123\n42\n', { runtimeNs: 123, answer: '42' }],
      ['aocr-runtime-ns:5\r\n  abc  \r\n', { runtimeNs: 5, answer: 'abc' }],
      ['aocr-runtime-ns:5\n\n', { runtimeNs: 5, answer: '' }],
      ['other\naocr-runtime-ns:7\n9\n', { runtimeNs: 7, answer: '9' }],
    ])('parses %j', (stdout, expected) => {
      expect(parseProgramOutput(stdout)).toEqual(expected);
    });

    test.each(['42\n', '', undefined])(
      'returns null without a runtime line: %j',
      (stdout) => {
        expect(parseProgramOutput(stdout)).toBeNull();
      }
    );
  });

  describe('runProcess()', () => {
    test('writes input to stdin and collects output', async () => {
      const child = fakeChild({ stdout: 'out', stderr: 'err', code: 3 });
      spawn.mockReturnValueOnce(child);

      const result = await runProcess('cmd', ['a'], { input: 'INPUT' });

      expect(spawn).toHaveBeenCalledWith('cmd', ['a'], expect.any(Object));
      expect(child.stdin.end).toHaveBeenCalledWith('INPUT');
      expect(result).toMatchObject({ code: 3, stdout: 'out', stderr: 'err' });
    });

    test('does not pass auth token to child env', async () => {
      process.env.AOC_AUTHENTICATION_TOKEN = 'SECRET';
      process.env.SOMETHING_ELSE = 'kept';
      spawn.mockReturnValueOnce(fakeChild());
      const { envOptions } = await import('../../src/config.js');
      envOptions.authenticationToken = 'AOC_AUTHENTICATION_TOKEN';

      await runProcess('cmd', []);

      const { env } = spawn.mock.calls[0][2];
      expect(env.AOC_AUTHENTICATION_TOKEN).toBeUndefined();
      expect(env.SOMETHING_ELSE).toBe('kept');
    });

    test('rejects if process fails to start', async () => {
      const error = Object.assign(new Error('nope'), { code: 'ENOENT' });
      spawn.mockReturnValueOnce(fakeChild({ error }));
      await expect(runProcess('cmd', [])).rejects.toThrow(error);
    });
  });

  describe('buildSolution()', () => {
    test('writes the entry program and builds it with roc', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: '0 errors and 0 warnings' })
      );

      const binary = await buildSolution(5, 2);

      const entry = join('src-dir', '.aocr-Day05-2.roc');
      expect(ensureDir).toHaveBeenCalledWith('build-dir');
      expect(outputFile).toHaveBeenCalledWith(
        entry,
        createEntrySource(5, 2),
        'utf8'
      );
      expect(binary).toBe(getBinaryFileName(5, 2));
      expect(spawn).toHaveBeenCalledWith(
        'roc',
        ['build', '--opt=speed', `--output=${binary}`, entry],
        expect.any(Object)
      );
      expect(remove).toHaveBeenCalledWith(entry);
      expect(loggerMock.warn).not.toHaveBeenCalled();
    });

    test('logs warnings', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: '0 errors and 2 warnings' })
      );
      await buildSolution(5, 1);
      expect(loggerMock.warn).toHaveBeenCalled();
    });

    test('succeeds and logs warnings if roc exits non zero for warnings only', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: '0 errors and 1 warning found', code: 1 })
      );
      await expect(buildSolution(5, 1)).resolves.toBe(getBinaryFileName(5, 1));
      expect(loggerMock.warn).toHaveBeenCalled();
    });

    test('throws build error if roc reports errors', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: '1 error and 0 warnings found', code: 1 })
      );
      await expect(buildSolution(5, 1)).rejects.toThrow(UserSolutionBuildError);
    });

    test('throws build error and removes entry if roc build fails', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: 'TYPE MISMATCH', code: 1 })
      );
      await expect(buildSolution(5, 1)).rejects.toThrow(UserSolutionBuildError);
      expect(remove).toHaveBeenCalledWith(join('src-dir', '.aocr-Day05-1.roc'));
    });

    test('throws RocNotFoundError if roc is not installed', async () => {
      const error = Object.assign(new Error('spawn roc ENOENT'), {
        code: 'ENOENT',
      });
      spawn.mockReturnValueOnce(fakeChild({ error }));
      await expect(buildSolution(5, 1)).rejects.toThrow(RocNotFoundError);
      expect(remove).toHaveBeenCalled();
    });
  });

  describe('execute()', () => {
    test.each([null, undefined, ''])(
      'throws if input is: "%s"',
      async (input) => {
        await expect(execute(1, 1, input)).rejects.toThrow(
          SolutionWorkerEmptyInputError
        );
      }
    );

    test('throws if level is invalid', async () => {
      await expect(execute(1, 3, 'input')).rejects.toThrow();
      expect(spawn).not.toHaveBeenCalled();
    });

    test('throws if solution file does not exist', async () => {
      pathExists.mockResolvedValueOnce(false);
      await expect(execute(1, 1, 'input')).rejects.toThrow(
        UserSolutionFileNotFoundError
      );
      expect(spawn).not.toHaveBeenCalled();
    });

    test('builds, runs binary with input, returns answer and runtime', async () => {
      pathExists.mockResolvedValueOnce(true);
      const runChild = fakeChild({ stdout: 'aocr-runtime-ns:4321\n1234\n' });
      spawn
        .mockReturnValueOnce(fakeChild({ stdout: 'built' }))
        .mockReturnValueOnce(runChild);

      const result = await execute(7, 2, 'INPUT');

      expect(spawn).toHaveBeenCalledTimes(2);
      expect(spawn.mock.calls[1][0]).toBe(getBinaryFileName(7, 2));
      expect(spawn.mock.calls[1][1]).toEqual([]);
      expect(runChild.stdin.end).toHaveBeenCalledWith('INPUT');
      expect(result).toEqual({ answer: '1234', runtimeNs: 4321 });
    });

    test('returns the answer if the program exits non zero after printing it', async () => {
      pathExists.mockResolvedValueOnce(true);
      spawn
        .mockReturnValueOnce(fakeChild())
        .mockReturnValueOnce(
          fakeChild({ stdout: 'aocr-runtime-ns:1\n99\n', code: 1 })
        );

      const result = await execute(1, 1, 'INPUT');

      expect(result).toEqual({ answer: '99', runtimeNs: 1 });
    });

    test('throws if program fails before printing its answer', async () => {
      pathExists.mockResolvedValueOnce(true);
      spawn
        .mockReturnValueOnce(fakeChild())
        .mockReturnValueOnce(
          fakeChild({ stderr: 'Roc crashed: boom', code: 1 })
        );

      await expect(execute(1, 1, 'INPUT')).rejects.toThrow(
        UserSolutionThrewError
      );
    });

    test('throws if the answer is empty', async () => {
      pathExists.mockResolvedValueOnce(true);
      spawn
        .mockReturnValueOnce(fakeChild())
        .mockReturnValueOnce(fakeChild({ stdout: 'aocr-runtime-ns:1\n\n' }));

      const error = await execute(1, 2, 'INPUT').catch((e) => e);
      expect(error).toBeInstanceOf(UserSolutionAnswerInvalidError);
      expect(error.message).toContain(
        'Your level_two returned an empty answer.'
      );
    });
  });
});
