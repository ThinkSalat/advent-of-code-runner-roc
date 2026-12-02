import { pathToFileURL } from 'node:url';

/**
 * Error raised if the solution runner is provided empty input.
 */
export class SolutionWorkerEmptyInputError extends Error {
  constructor(...args) {
    super('Provided puzzle input was empty', ...args);
    this.name = 'SolutionWorkerEmptyInputError';
  }
}

/**
 * Error raised if the roc compiler could not be started.
 */
export class RocNotFoundError extends Error {
  constructor(command, ...args) {
    super(
      `Could not run the Roc compiler ("${command}"). Install Roc (https://www.roc-lang.org/install) and make sure it is on your PATH, or set AOC_ROC_COMMAND to the full path of the roc executable.`,
      ...args
    );
    this.name = 'RocNotFoundError';
  }
}

/**
 * Error raised if the users solution file fails to compile.
 */
export class UserSolutionBuildError extends Error {
  constructor(fileName, output, ...args) {
    super(
      [
        `Your solution file failed to build (${pathToFileURL(fileName)}):`,
        output,
      ].join('\n\n'),
      ...args
    );
    this.name = 'UserSolutionBuildError';
  }
}

/**
 * Error raised if users solution returns an empty answer.
 */
export class UserSolutionAnswerInvalidError extends Error {
  constructor(fileName, level, ...args) {
    super(
      [
        `Your solution for level ${level} returned an empty answer.`,
        `at ${pathToFileURL(fileName)}`,
      ].join('\n    '),
      ...args
    );
    this.name = 'UserSolutionAnswerInvalidError';
  }
}

/**
 * Error raised if the users program does not print what AoC.solve! prints.
 */
export class UserSolutionOutputInvalidError extends Error {
  constructor(fileName, stdout, ...args) {
    super(
      [
        'Your program did not print a runtime and an answer. Its main! must call AoC.solve!.',
        `at ${pathToFileURL(fileName)}`,
        stdout ? `It printed:\n${stdout.trim()}` : 'It printed nothing.',
      ].join('\n    '),
      ...args
    );
    this.name = 'UserSolutionOutputInvalidError';
  }
}

/**
 * Error raised if users solution file cannot be found.
 */
export class UserSolutionFileNotFoundError extends Error {
  constructor(fileName, ...args) {
    super(
      `Could not load your solution file, ensure file exits (${pathToFileURL(
        fileName
      )})`,
      ...args
    );
    this.name = 'UserSolutionFileNotFoundError';
  }
}

/**
 * Creates a new stack trace which merges the message
 * and the original errors stack trace.
 * @param {String} message
 * @param {Error} originalError
 */
const withOriginalErrorStack = (message, originalError) =>
  [
    message,
    `↳ ${originalError?.stack ? originalError.stack : originalError}`,
  ].join('\n');

/**
 * Error raised if a users solution exits unsuccessfully (crash, Err from a level, etc).
 */
export class UserSolutionThrewError extends Error {
  constructor(cause) {
    super('Your code raised the following Error:', { cause });
    this.message = withOriginalErrorStack(this.message, cause);
    this.name = 'UserSolutionThrewError';
  }
}
