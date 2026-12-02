import { ensureDir, pathExists } from 'fs-extra/esm';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { platform } from 'node:process';
import { envOptions, getConfigValue } from '../config.js';
import {
  RocNotFoundError,
  SolutionWorkerEmptyInputError,
  UserSolutionAnswerInvalidError,
  UserSolutionBuildError,
  UserSolutionFileNotFoundError,
  UserSolutionOutputInvalidError,
  UserSolutionThrewError,
} from '../errors/solutionWorkerErrors.js';
import { logger } from '../logger.js';

/**
 * Runs the users Roc solution for a puzzle.
 *
 * Each day is a Roc app (src/day_XX.roc) whose `main!` calls `AoC.solve!` from
 * the runner's Roc package (see package/AoC.roc). The app is compiled with
 * `roc build`, then run as `<binary> <level>` with the puzzle input on stdin.
 * `AoC.solve!` runs that level and prints how long the solution took in
 * nanoseconds, then the answer, each on its own line.
 */

/**
 * `roc build` exit codes.
 */
const rocExitCodes = { success: 0, errors: 1, warnings: 2 };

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
 * Parses what `AoC.solve!` prints when running a single level: the runtime in
 * nanoseconds, then the answer. Returns null if the output is not in that form.
 * @param {String} stdout
 * @returns {{answer:String, runtimeNs:Number}|null}
 */
export const parseSolveOutput = (stdout) => {
  const [runtime, ...answerLines] = (stdout ?? '')
    .replace(/\r?\n$/, '')
    .split(/\r?\n/);
  if (!/^\d+$/.test(runtime) || !answerLines.length) {
    return null;
  }
  return {
    runtimeNs: Number(runtime),
    answer: answerLines.join('\n').trim(),
  };
};

/**
 * Spawns a process and resolves once it closes.
 * Rejects only if the process could not be started.
 * @private
 * @param {String} command
 * @param {String[]} args
 * @param {Object} options
 * @param {String} [options.input] - Written to the process stdin.
 * @param {Boolean} [options.passthroughStderr] - Write stderr to our stderr as it arrives.
 * @returns {Promise<{code:Number, signal:String, stdout:String, stderr:String}>}
 */
export const runProcess = (
  command,
  args,
  { input = '', passthroughStderr = false } = {}
) =>
  new Promise((resolve, reject) => {
    // omit the auth token from the users program env.
    const { [envOptions.authenticationToken]: _, ...childEnv } = process.env;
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
      resolve({ code, signal, stdout, stderr });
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
  switch (result.code) {
    case rocExitCodes.success:
      logger.debug(output);
      break;
    case rocExitCodes.warnings:
      // surface compiler warnings, they often point at the bug.
      logger.warn(output);
      break;
    default:
      throw new UserSolutionBuildError(solutionFileName, output);
  }

  return binaryFileName;
};

/**
 * Builds and executes the users solution for the puzzle
 * and returns the answer and how long the solution took to run.
 * @param {Number} day
 * @param {Number} level
 * @param {String} input
 * @throws {SolutionWorkerEmptyInputError}
 * @throws {UserSolutionFileNotFoundError}
 * @throws {RocNotFoundError}
 * @throws {UserSolutionBuildError}
 * @throws {UserSolutionThrewError}
 * @throws {UserSolutionOutputInvalidError}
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
  const { code, signal, stdout, stderr } = await runProcess(
    binaryFileName,
    [level.toString()],
    { input, passthroughStderr: true }
  );

  // AoC.solve! only prints once the solution returned an answer, and the
  // answer is the last thing it prints.
  const result = parseSolveOutput(stdout);

  if (!result) {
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
    throw new UserSolutionOutputInvalidError(solutionFileName, stdout);
  }

  // basic-cli exits with code 1 after a `dbg` runs or an `expect` fails, even
  // when `main!` succeeds, so they can't be left in unnoticed.
  if (code !== 0) {
    logger.warn(
      `${solutionFileName} exited with code ${code} after printing its answer. basic-cli does this when a dbg ran or an expect failed.`
    );
  }

  if (!result.answer) {
    throw new UserSolutionAnswerInvalidError(solutionFileName, level);
  }

  return result;
};
