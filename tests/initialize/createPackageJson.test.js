import { describe, jest, test, beforeEach } from '@jest/globals';
import { join } from 'node:path';
import { mockConfig, mockLogger } from '../mocks.js';

// setup mocks
mockLogger();
const { getConfigValue } = mockConfig();
jest.unstable_mockModule('fs-extra/esm', () => ({
  pathExists: jest.fn(),
  readJson: jest.fn(),
  writeJson: jest.fn(),
}));

// import after mocks set up
const { pathExists, readJson, writeJson } = await import('fs-extra/esm');
const { createPackageJson, packageNameFromDir } = await import(
  '../../src/initialize/createPackageJson.js'
);

const config = {
  cwd: join('C:', 'Users', 'me', 'AoC 2026'),
  'meta.name': 'advent-of-code-runner-roc',
  'meta.installSource': 'github:owner/advent-of-code-runner-roc',
};

describe('initialize', () => {
  describe('packageNameFromDir()', () => {
    test.each([
      [join('a', 'aoc2026roc'), 'aoc2026roc'],
      [join('a', 'AoC 2026'), 'aoc-2026'],
      [join('a', '_Advent!!Code'), 'advent-code'],
      [join('a', '...'), 'advent-of-code'],
    ])('%s -> %s', (dir, expected) => {
      expect(packageNameFromDir(dir)).toBe(expected);
    });
  });

  describe('createPackageJson()', () => {
    beforeEach(() => {
      jest.resetAllMocks();
      getConfigValue.mockImplementation((key) => config[key]);
    });

    test.each([null, undefined])('throws if year is: "%s"', async (year) => {
      await expect(async () => createPackageJson(year)).rejects.toThrow();
    });

    test('creates a new package.json', async () => {
      pathExists.mockResolvedValue(false);

      await createPackageJson(2026);

      expect(readJson).not.toHaveBeenCalled();
      const [path, written] = writeJson.mock.calls[0];
      expect(path).toBe(join(config.cwd, 'package.json'));
      expect(written).toEqual({
        name: 'aoc-2026',
        version: '1.0.0',
        private: true,
        type: 'module',
        description: 'Solutions to Advent of Code 2026',
        scripts: {
          solve: 'advent-of-code-runner-roc solve',
          day: 'advent-of-code-runner-roc solve',
          submit: 'advent-of-code-runner-roc submit',
          stats: 'advent-of-code-runner-roc stats',
          auth: 'advent-of-code-runner-roc auth',
          import: 'advent-of-code-runner-roc import',
          help: 'advent-of-code-runner-roc help',
        },
        dependencies: {
          'advent-of-code-runner-roc': 'github:owner/advent-of-code-runner-roc',
        },
      });
    });

    test('keeps existing fields when package.json exists', async () => {
      pathExists.mockResolvedValue(true);
      readJson.mockResolvedValue({
        name: 'mine',
        main: 'index.js',
        scripts: { lint: 'eslint' },
        dependencies: { lodash: '^4.0.0' },
      });

      await createPackageJson(2025);

      const written = writeJson.mock.calls[0][1];
      expect(written.name).toBe('mine');
      expect(written.main).toBeUndefined();
      expect(written.scripts.lint).toBe('eslint');
      expect(written.scripts.solve).toBe('advent-of-code-runner-roc solve');
      expect(written.dependencies).toEqual({
        lodash: '^4.0.0',
        'advent-of-code-runner-roc': 'github:owner/advent-of-code-runner-roc',
      });
    });
  });
});
