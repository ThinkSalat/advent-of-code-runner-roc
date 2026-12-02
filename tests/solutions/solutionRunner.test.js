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
}));
jest.unstable_mockModule('node:child_process', () => ({ spawn: jest.fn() }));

const { spawn } = await import('node:child_process');
const { pathExists, ensureDir } = await import('fs-extra/esm');
const {
  execute,
  buildSolution,
  getSolutionFileName,
  getBinaryFileName,
  parseAnswerFromStdout,
  parseLogLinesFromStdout,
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

  describe('parseAnswerFromStdout()', () => {
    test.each([
      ['42\n', '42'],
      ['42', '42'],
      ['42\r\n', '42'],
      ['debug\nmore debug\n1234\n', '1234'],
      ['debug\r\n  abc  \r\n', 'abc'],
      ['debug\n\n', ''],
      ['', ''],
      [undefined, ''],
    ])('parses %j as %j', (stdout, expected) => {
      expect(parseAnswerFromStdout(stdout)).toBe(expected);
    });
  });

  describe('parseLogLinesFromStdout()', () => {
    test.each([
      ['42\n', []],
      ['a\nb\n42\n', ['a', 'b']],
      ['a\r\nb\r\n42\r\n', ['a', 'b']],
      ['', []],
    ])('parses %j as %j', (stdout, expected) => {
      expect(parseLogLinesFromStdout(stdout)).toEqual(expected);
    });
  });

  describe('runProcess()', () => {
    test('writes input to stdin and collects output', async () => {
      const child = fakeChild({ stdout: 'out', stderr: 'err', code: 3 });
      spawn.mockReturnValueOnce(child);

      const result = await runProcess('cmd', ['a'], { input: 'INPUT' });

      expect(spawn).toHaveBeenCalledWith('cmd', ['a'], expect.any(Object));
      expect(child.stdin.end).toHaveBeenCalledWith('INPUT');
      expect(result).toMatchObject({ code: 3, stdout: 'out', stderr: 'err' });
      expect(result.runtimeNs).toBeGreaterThanOrEqual(0);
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
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: '0 errors and 0 warnings' })
      );

      const binary = await buildSolution(5);

      expect(ensureDir).toHaveBeenCalledWith('build-dir');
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

    test('logs warnings', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: '0 errors and 2 warnings' })
      );
      await buildSolution(5);
      expect(loggerMock.warn).toHaveBeenCalled();
    });

    test('throws build error if roc build fails', async () => {
      spawn.mockReturnValueOnce(
        fakeChild({ stdout: 'TYPE MISMATCH', code: 1 })
      );
      await expect(buildSolution(5)).rejects.toThrow(UserSolutionBuildError);
    });

    test('throws RocNotFoundError if roc is not installed', async () => {
      const error = Object.assign(new Error('spawn roc ENOENT'), {
        code: 'ENOENT',
      });
      spawn.mockReturnValueOnce(fakeChild({ error }));
      await expect(buildSolution(5)).rejects.toThrow(RocNotFoundError);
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

    test('builds, runs binary with level and input, returns answer', async () => {
      pathExists.mockResolvedValueOnce(true);
      const runChild = fakeChild({ stdout: '1234\n' });
      spawn
        .mockReturnValueOnce(fakeChild({ stdout: 'built' }))
        .mockReturnValueOnce(runChild);

      const result = await execute(7, 2, 'INPUT');

      expect(spawn).toHaveBeenCalledTimes(2);
      expect(spawn.mock.calls[1][0]).toBe(getBinaryFileName(7));
      expect(spawn.mock.calls[1][1]).toEqual(['2']);
      expect(runChild.stdin.end).toHaveBeenCalledWith('INPUT');
      expect(result.answer).toBe('1234');
      expect(result.runtimeNs).toBeGreaterThanOrEqual(0);
    });

    test('prints lines before the answer', async () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      pathExists.mockResolvedValueOnce(true);
      spawn
        .mockReturnValueOnce(fakeChild())
        .mockReturnValueOnce(fakeChild({ stdout: 'debug 1\ndebug 2\n99\n' }));

      const result = await execute(1, 1, 'INPUT');

      expect(result.answer).toBe('99');
      expect(logSpy).toHaveBeenCalledWith('debug 1\ndebug 2');
      logSpy.mockRestore();
    });

    test('throws if program exits with non zero code', async () => {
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

    test('throws if program prints no answer', async () => {
      pathExists.mockResolvedValueOnce(true);
      spawn
        .mockReturnValueOnce(fakeChild())
        .mockReturnValueOnce(fakeChild({ stdout: '\n' }));

      await expect(execute(1, 1, 'INPUT')).rejects.toThrow(
        UserSolutionAnswerInvalidError
      );
    });
  });
});
