import { ensureDir, outputFile, pathExists, remove } from 'fs-extra/esm';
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
  UserSolutionThrewError,
} from '../errors/solutionWorkerErrors.js';
import { logger } from '../logger.js';

/**
 * Runs the users Roc solution for a puzzle.
 *
 * A solution is a Roc module (src/DayXX.roc) exposing `level_one` and
 * `level_two`, which take the puzzle input and return the answer. The runner
 * writes a small program next to it that reads the input from stdin, times the
 * call to the level's function and prints the runtime followed by the answer.
 * That program is compiled with `roc build` and run. Generating it in the
 * solutions dir means compiler errors point at the users file.
 *
 * Only the call to the users function is timed, not the build, the process
 * start up or reading the input.
 */

/**
 * The prefix of the line the generated program prints with the runtime.
 * The answer follows on the next line.
 */
export const runtimeLinePrefix = 'aocr-runtime-ns:';

/**
 * The name of the users function for each level.
 */
const levelFunctionNames = { 1: 'level_one', 2: 'level_two' };

/**
 * Pads the day to two digits (1 -> "01").
 * @private
 * @param {Number} day
 */
const padDay = (day) => day.toString().padStart(2, '0');

/**
 * Returns the name of the Roc module for the given day (1 -> "Day01").
 * The module name must match its file name.
 * @param {Number} day
 */
export const getModuleName = (day) => `Day${padDay(day)}`;

/**
 * Returns the file name of the solution file for the given day.
 * @param {Number} day
 */
export const getSolutionFileName = (day) =>
  join(getConfigValue('paths.solutionsDir'), `${getModuleName(day)}.roc`);

/**
 * Returns the file name of the program generated to run the given level.
 * @param {Number} day
 * @param {Number} level
 */
export const getEntryFileName = (day, level) =>
  join(
    getConfigValue('paths.solutionsDir'),
    `.aocr-${getModuleName(day)}-${level}.roc`
  );

/**
 * Returns the file name of the compiled binary for the given day and level.
 * @param {Number} day
 * @param {Number} level
 * @param {String} platformName
 */
export const getBinaryFileName = (day, level, platformName = platform) =>
  join(
    getConfigValue('paths.buildDir'),
    `${getModuleName(day)}-${level}${/^win/.test(platformName) ? '.exe' : ''}`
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
 * Returns the source of the program which runs the users solution for a level.
 * @param {Number} day
 * @param {Number} level
 */
export const createEntrySource = (day, level) => {
  const moduleName = getModuleName(day);
  return [
    'app [main!] {',
    `\tpf: platform "${getConfigValue('roc.platform')}",`,
    '}',
    '',
    'import pf.Monotonic',
    'import pf.Stdin',
    'import pf.Stdout',
    `import ${moduleName}`,
    '',
    'main! = |_args| {',
    '\tbytes = Stdin.read_to_end!()?',
    '\traw = Str.from_utf8(bytes) ? |err| InvalidUtf8(err)',
    '\tinput = raw.drop_suffix("\\n")',
    '\tstart = Monotonic.now!()',
    `\tanswer = ${moduleName}.${levelFunctionNames[level]}(input).to_str()`,
    '\truntime = start.elapsed!()',
    `\tStdout.line!("${runtimeLinePrefix}\${runtime.to_nanos().to_str()}")?`,
    '\tStdout.line!(answer)',
    '}',
    '',
  ].join('\n');
};

/**
 * Parses the output of the generated program.
 * Returns null if the program did not get as far as printing its runtime.
 * @param {String} stdout
 * @returns {{answer:String, runtimeNs:Number}|null}
 */
export const parseProgramOutput = (stdout) => {
  const lines = (stdout ?? '').replace(/\r?\n$/, '').split(/\r?\n/);
  const runtimeIndex = lines.findLastIndex((line) =>
    line.startsWith(runtimeLinePrefix)
  );
  if (runtimeIndex === -1) {
    return null;
  }
  return {
    runtimeNs: Number(lines[runtimeIndex].slice(runtimeLinePrefix.length)),
    answer: lines
      .slice(runtimeIndex + 1)
      .join('\n')
      .trim(),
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
 * Compiles the program which runs the level of the days solution
 * and returns the path of the binary.
 * @param {Number} day
 * @param {Number} level
 * @throws {RocNotFoundError}
 * @throws {UserSolutionBuildError}
 */
export const buildSolution = async (day, level) => {
  const entryFileName = getEntryFileName(day, level);
  const binaryFileName = getBinaryFileName(day, level);
  const rocCommand = getConfigValue('roc.command');

  await ensureDir(getConfigValue('paths.buildDir'));
  await outputFile(entryFileName, createEntrySource(day, level), 'utf8');

  logger.debug('building %s to %s', entryFileName, binaryFileName);
  let result;
  try {
    result = await runProcess(rocCommand, [
      'build',
      `--opt=${getConfigValue('roc.opt')}`,
      `--output=${binaryFileName}`,
      entryFileName,
    ]);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new RocNotFoundError(rocCommand, { cause: error });
    }
    throw error;
  } finally {
    await remove(entryFileName);
  }

  // roc exits non zero for warnings too (such as using `dbg`), only fail the
  // build if it did not report zero errors.
  const output = `${result.stdout}${result.stderr}`.trim();
  if (result.code !== 0 && !/\b0 errors and \d+ warnings?/.test(output)) {
    throw new UserSolutionBuildError(getSolutionFileName(day), output);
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
 * and returns the answer and how long the users function took to run.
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

  const binaryFileName = await buildSolution(day, level);

  logger.debug('running %s', binaryFileName);
  const { code, signal, stdout, stderr } = await runProcess(
    binaryFileName,
    [],
    {
      input,
      passthroughStderr: true,
    }
  );

  // the program finished the users function if it printed the runtime. It can
  // still exit non zero afterwards, basic-cli does when `dbg` was used.
  const result = parseProgramOutput(stdout);
  if (!result) {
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

  if (!result.answer) {
    throw new UserSolutionAnswerInvalidError(
      solutionFileName,
      levelFunctionNames[level]
    );
  }

  return result;
};
