import { pathExists, readJson, writeJson } from 'fs-extra/esm';
import { basename, join } from 'node:path';
import { getConfigValue } from '../config.js';
import { logger } from '../logger.js';

/**
 * Returns a valid package name based on the name of the directory.
 * @param {String} cwd
 */
export const packageNameFromDir = (cwd) =>
  basename(cwd)
    .toLowerCase()
    .replace(/[^a-z0-9-._~]+/g, '-')
    .replace(/^[-._]+/, '') || 'advent-of-code';

/**
 * Creates (or updates) the package.json file in the cwd.
 */
export const createPackageJson = async (year) => {
  logger.debug('creating package.json file');

  if (year == null) {
    throw new Error('null or undefined year');
  }

  const cwd = getConfigValue('cwd');
  const packageJsonPath = join(cwd, 'package.json');

  // keep anything the user already had if re-initializing a directory.
  const originalPackageJson = (await pathExists(packageJsonPath))
    ? await readJson(packageJsonPath)
    : {};

  // update the original package json with values the user will need to run our cli
  const { main, ...updatedPackageJson } = {
    name: packageNameFromDir(cwd),
    version: '1.0.0',
    private: true,
    ...originalPackageJson,
    type: 'module',
    description: `Solutions to Advent of Code ${year}`,
    scripts: {
      ...originalPackageJson.scripts,
      solve: 'advent-of-code-runner-roc solve',
      // shorthand for solve: `pnpm day 1 2` runs day 1 level 2.
      day: 'advent-of-code-runner-roc solve',
      submit: 'advent-of-code-runner-roc submit',
      stats: 'advent-of-code-runner-roc stats',
      auth: 'advent-of-code-runner-roc auth',
      import: 'advent-of-code-runner-roc import',
      help: 'advent-of-code-runner-roc help',
    },
    dependencies: {
      ...originalPackageJson.dependencies,
      // not published to npm, installed straight from its git repository.
      [getConfigValue('meta.name')]: getConfigValue('meta.installSource'),
    },
  };

  // save the updated package json file.
  await writeJson(packageJsonPath, updatedPackageJson, { spaces: '\t' });
  logger.debug('saved package.json file');
};
