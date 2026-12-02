import { ensureDir, pathExists } from 'fs-extra/esm';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { hrtime, platform } from 'node:process';
import { envOptions, getConfigValue } from '../config.js';
import {
  RocNotFoundError,
  SolutionWorkerEmptyInputError,
  UserSolutionAnswerInvalidError,
  UserSolutionBuildError,
  UserSolutionFileNotFoundError,
  UserSolutionThrewError,
} from '../errors/solutionWorkerErrors.js';
import { logger } from '../logger.js';

/**
 * Runs the users Roc solution for a puzzle.
 *
 * The solution file is compiled with `roc build`, then the resulting binary is
 * executed as `<binary> <level>` with the puzzle input written to its stdin.
 * The last line the program writes to stdout is the answer. Any lines printed
 * before it are passed through to the terminal so the user can debug, as is
 * everything the program writes to stderr (e.g. `dbg` output).
 *
 * Only the execution of the built binary is timed, not the compilation.
 */

/**
 * Pads the day to two digits (1 -> "01").
 * @private
 * @param {Number} day
 */
const padDay = (day) => day.toString().padStart(2, '0');

/**
 * Returns the file name of the solution file for the given day.
 * @param {Number} day
 */
export const getSolutionFileName = (day) =>
  join(getConfigValue('paths.solutionsDir'), `day_${padDay(day)}.roc`);

/**
 * Returns the file name of the compiled binary for the given day.
 * @param {Number} day
 * @param {String} platformName
 */
export const getBinaryFileName = (day, platformName = platform) =>
  join(
    getConfigValue('paths.buildDir'),
    `day_${padDay(day)}${/^win/.test(platformName) ? '.exe' : ''}`
  );

/**
 * Ensures the level is one the runner knows how to execute.
 * @private
 * @param {Number} level
 */
export const assertLevelIsValid = (level) => {
  if (!getConfigValue('aoc.validation.levels').includes(level)) {
    throw new Error(`Unknown solution level: ${level}`);
  }
};

/**
 * Returns the answer printed by the users program: the last line of stdout.
 * Returns an empty string if nothing was printed.
 * @param {String} stdout
 */
export const parseAnswerFromStdout = (stdout) =>
  (stdout ?? '')
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .at(-1)
    .trim();

/**
 * Returns the lines the users program printed before its answer line.
 * @param {String} stdout
 */
export const parseLogLinesFromStdout = (stdout) =>
  (stdout ?? '')
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .slice(0, -1);

/**
 * Spawns a process and resolves once it closes.
 * Rejects only if the process could not be started.
 * @private
 * @param {String} command
 * @param {String[]} args
 * @param {Object} options
 * @param {String} [options.input] - Written to the process stdin.
 * @param {Boolean} [options.passthroughStderr] - Write stderr to our stderr as it arrives.
 * @returns {Promise<{code:Number, signal:String, stdout:String, stderr:String, runtimeNs:Number}>}
 */
export const runProcess = (
  command,
  args,
  { input = '', passthroughStderr = false } = {}
) =>
  new Promise((resolve, reject) => {
    // omit the auth token from the users program env.
    const { [envOptions.authenticationToken]: _, ...childEnv } = process.env;
    const start = hrtime.bigint();
    const child = spawn(command, args, {
      env: childEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (data) => {
      stdout += data;
    });
    child.stderr.on('data', (data) => {
      stderr += data;
      if (passthroughStderr) {
        process.stderr.write(data);
      }
    });

    child.once('error', reject);
    child.once('close', (code, signal) => {
      const end = hrtime.bigint();
      resolve({
        code,
        signal,
        stdout,
        stderr,
        runtimeNs: Number(end - start),
      });
    });

    // the program may exit without reading its input, ignore the broken pipe.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });

/**
 * Compiles the solution file for the day and returns the path of the binary.
 * @param {Number} day
 * @throws {RocNotFoundError}
 * @throws {UserSolutionBuildError}
 */
export const buildSolution = async (day) => {
  const solutionFileName = getSolutionFileName(day);
  const binaryFileName = getBinaryFileName(day);
  const rocCommand = getConfigValue('roc.command');

  await ensureDir(getConfigValue('paths.buildDir'));

  logger.debug('building %s to %s', solutionFileName, binaryFileName);
  let result;
  try {
    result = await runProcess(rocCommand, [
      'build',
      `--opt=${getConfigValue('roc.opt')}`,
      `--output=${binaryFileName}`,
      solutionFileName,
    ]);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new RocNotFoundError(rocCommand, { cause: error });
    }
    throw error;
  }

  const output = `${result.stdout}${result.stderr}`.trim();
  if (result.code !== 0) {
    throw new UserSolutionBuildError(solutionFileName, output);
  }

  // surface compiler warnings, they often point at the bug.
  if (/[1-9]\d* warnings?/.test(output)) {
    logger.warn(output);
  } else {
    logger.debug(output);
  }

  return binaryFileName;
};

/**
 * Builds and executes the users solution for the puzzle
 * and returns the answer and how long the program took to run.
 * @param {Number} day
 * @param {Number} level
 * @param {String} input
 * @throws {SolutionWorkerEmptyInputError}
 * @throws {UserSolutionFileNotFoundError}
 * @throws {RocNotFoundError}
 * @throws {UserSolutionBuildError}
 * @throws {UserSolutionThrewError}
 * @throws {UserSolutionAnswerInvalidError}
 * @returns {Promise<{answer:string, runtimeNs:number}>}
 */
export const execute = async (day, level, input) => {
  logger.debug('executing user solution', { day, level });

  if (!input) {
    throw new SolutionWorkerEmptyInputError();
  }

  assertLevelIsValid(level);

  // ensure the user actually has the file we're trying to execute.
  const solutionFileName = getSolutionFileName(day);
  if (!(await pathExists(solutionFileName))) {
    throw new UserSolutionFileNotFoundError(solutionFileName);
  }

  const binaryFileName = await buildSolution(day);

  logger.debug('running %s %s', binaryFileName, level);
  const { code, signal, stdout, stderr, runtimeNs } = await runProcess(
    binaryFileName,
    [level.toString()],
    { input, passthroughStderr: true }
  );

  // pass through anything the user printed before their answer.
  const logLines = parseLogLinesFromStdout(stdout);
  if (logLines.length) {
    console.log(logLines.join('\n'));
  }

  if (code !== 0) {
    throw new UserSolutionThrewError(
      new Error(
        [
          `${solutionFileName} exited with ${
            signal ? `signal ${signal}` : `code ${code}`
          }`,
          stderr.trim(),
        ]
          .filter(Boolean)
          .join('\n')
      )
    );
  }

  const answer = parseAnswerFromStdout(stdout);
  if (!answer) {
    throw new UserSolutionAnswerInvalidError(solutionFileName, level);
  }

  return { answer, runtimeNs };
};
