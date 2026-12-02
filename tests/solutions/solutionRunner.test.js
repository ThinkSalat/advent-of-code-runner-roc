import { beforeEach, describe, jest, test } from '@jest/globals';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import {
  RocNotFoundError,
  SolutionWorkerEmptyInputError,
  UserSolutionAnswerInvalidError,
  UserSolutionBuildError,
  UserSolutionFileNotFoundError,
  UserSolutionOutputInvalidError,
  UserSolutionThrewError,
} from '../../src/errors/solutionWorkerErrors.js';
import { mockConfig, mockLogger } from '../mocks.js';

// setup mocks.
const { getConfigValue } = mockConfig();
const loggerMock = mockLogger();
jest.unstable_mockModule('fs-extra/esm', () => ({
  pathExists: jest.fn(),
  ensureDir: jest.fn(),
}));
jest.unstable_mockModule('node:child_process', () => ({ spawn: jest.fn() }));

const { spawn } = await import('node:child_process');
const { pathExists, ensureDir } = await import('fs-extra/esm');
const {
  execute,
  buildSolution,
  getSolutionFileName,
  getBinaryFileName,
  parseSolveOutput,
  assertLevelIsValid,
  runProcess,
} = await import('../../src/solutions/solutionRunner.js');

const config = {
  'paths.solutionsDir': 'src-dir',
  'paths.buildDir': 'build-dir',
  'roc.command': 'roc',
  'roc.opt': 'speed',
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

  describe('getSolutionFileName()', () => {
    test('returns roc file in solutions dir', () => {
      expect(getSolutionFileName(1)).toBe(join('src-dir', 'day_01.roc'));
      expect(getSolutionFileName(12)).toBe(join('src-dir', 'day_12.roc'));
    });
  });

  describe('getBinaryFileName()', () => {
    test('adds .exe on windows', () => {
      expect(getBinaryFileName(3, 'win32')).toBe(
        join('build-dir', 'day_03.exe')
      );
    });

    test.each(['linux', 'darwin'])('no extension on %s', (platformName) => {
      expect(getBinaryFileName(3, platformName)).toBe(
        join('build-dir', 'day_03')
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

  describe('parseSolveOutput()', () => {
    test.each([
      ['123\n42\n', { runtimeNs: 123, answer: '42' }],
      ['5\r\n  abc  \r\n', { runtimeNs: 5, answer: 'abc' }],
      ['5\n\n', { runtimeNs: 5, answer: '' }],
      ['7\nline 1\nline 2\n', { runtimeNs: 7, answer: 'line 1\nline 2' }],
    ])('parses %j', (stdout, expected) => {
      expect(parseSolveOutput(stdout)).toEqual(expected);
    });

    test.each(['42\n', 'abc\n42\n', '1.5\n42\n', '', undefined])(
      'returns null for %j',
      (stdout) => {
        expect(parseSolveOutput(stdout)).toBeNull();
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
    test('runs roc build with output and opt', async () => {
      spawn.mockReturnValueOnce(fakeChild({ code: 0 }));

      const binary = await buildSolution(5);

      expect(ensureDir).toHaveBeenCalledWith('build-dir');
      expect(binary).toBe(getBinaryFileName(5));
      expect(spawn).toHaveBeenCalledWith(
        'roc',
        [
          'build',
          '--opt=speed',
          `--output=${binary}`,
          join('src-dir', 'day_05.roc'),
        ],
        expect.any(Object)
      );
      expect(loggerMock.warn).not.toHaveBeenCalled();
    });

    test('logs warnings when roc exits with 2', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: '0 errors and 2 warnings', code: 2 })
      );
      await expect(buildSolution(5)).resolves.toBe(getBinaryFileName(5));
      expect(loggerMock.warn).toHaveBeenCalledWith('0 errors and 2 warnings');
    });

    test.each([1, 3, null])(
      'throws build error when roc exits with %s',
      async (code) => {
        spawn.mockReturnValueOnce(fakeChild({ stdout: 'TYPE MISMATCH', code }));
        await expect(buildSolution(5)).rejects.toThrow(UserSolutionBuildError);
      }
    );

    test('throws RocNotFoundError if roc is not installed', async () => {
      const error = Object.assign(new Error('spawn roc ENOENT'), {
        code: 'ENOENT',
      });
      spawn.mockReturnValueOnce(fakeChild({ error }));
      await expect(buildSolution(5)).rejects.toThrow(RocNotFoundError);
    });
  });

  describe('execute()', () => {
    /**
     * Mocks a successful build followed by a run with the given output.
     */
    const mockRun = (run) => {
      pathExists.mockResolvedValueOnce(true);
      const runChild = fakeChild(run);
      spawn.mockReturnValueOnce(fakeChild()).mockReturnValueOnce(runChild);
      return runChild;
    };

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

    test('builds, runs binary with level and input, returns answer and runtime', async () => {
      const runChild = mockRun({ stdout: '4321\n1234\n' });

      const result = await execute(7, 2, 'INPUT');

      expect(spawn).toHaveBeenCalledTimes(2);
      expect(spawn.mock.calls[1][0]).toBe(getBinaryFileName(7));
      expect(spawn.mock.calls[1][1]).toEqual(['2']);
      expect(runChild.stdin.end).toHaveBeenCalledWith('INPUT');
      expect(result).toEqual({ answer: '1234', runtimeNs: 4321 });
      expect(loggerMock.warn).not.toHaveBeenCalled();
    });

    test('returns the answer and warns if the program exits 1 after printing it (dbg)', async () => {
      mockRun({ stdout: '1\n99\n', stderr: '[ROC DBG] 5', code: 1 });

      const result = await execute(1, 1, 'INPUT');

      expect(result).toEqual({ answer: '99', runtimeNs: 1 });
      expect(loggerMock.warn).toHaveBeenCalled();
    });

    test('throws if the solution fails', async () => {
      mockRun({
        stderr: 'Program exited with error: LevelFailed(NotImplemented)',
        code: 1,
      });

      const error = await execute(1, 1, 'INPUT').catch((e) => e);

      expect(error).toBeInstanceOf(UserSolutionThrewError);
      expect(error.message).toContain('LevelFailed(NotImplemented)');
    });

    test('throws if the program exits 0 without the solve output', async () => {
      mockRun({ stdout: 'hello\n' });
      await expect(execute(1, 1, 'INPUT')).rejects.toThrow(
        UserSolutionOutputInvalidError
      );
    });

    test('throws if the answer is empty', async () => {
      mockRun({ stdout: '1\n\n' });

      const error = await execute(1, 2, 'INPUT').catch((e) => e);

      expect(error).toBeInstanceOf(UserSolutionAnswerInvalidError);
      expect(error.message).toContain(
        'Your solution for level 2 returned an empty answer.'
      );
    });
  });
});
