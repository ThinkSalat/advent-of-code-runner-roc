import { describe, jest, test, afterEach } from '@jest/globals';
import { mockConfig, mockLogger } from '../mocks.js';

// set up mocks
mockLogger();
const { getConfigValue } = mockConfig();

// import after setting up the mock so the modules import the mocked version
const {
  getAllPuzzlesForYear,
  puzzleIsInFuture,
  getTotalPuzzleCount,
  puzzleHasLevel,
  getDaysForYear,
} = await import('../../src/validation/validatePuzzle.js');

const range = (n) => [...Array(n).keys()].map((x) => x + 1);

/**
 * Mocks the aoc.validation config, defaulting to the real event shape.
 */
const mockValidationConfig = ({ days = range(25), levels = [1, 2] }) => {
  const values = {
    'aoc.validation.days': days,
    'aoc.validation.levels': levels,
    'aoc.validation.twelveDayEventsSince': 2025,
    'aoc.validation.twelveDayEventDays': 12,
  };
  getConfigValue.mockImplementation((key) => {
    if (!(key in values)) {
      throw new Error(`unexpected getConfigValue call in test: ${key}`);
    }
    return values[key];
  });
};

afterEach(() => {
  jest.resetAllMocks();
});

describe('validatePuzzle', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  describe('puzzleIsInFuture()', () => {
    beforeAll(() => {
      jest.useFakeTimers();
    });

    afterAll(() => {
      jest.useRealTimers();
    });

    test('returns false - year in past', () => {
      jest.setSystemTime(new Date(2022, 11, 3));
      const result = puzzleIsInFuture(2019, 5);
      expect(result).toBe(false);
    });

    test('returns true - year in future', () => {
      jest.setSystemTime(new Date(2022, 11, 3));
      const result = puzzleIsInFuture(2045, 5);
      expect(result).toBe(true);
    });

    test('returns false - same year, day in past', () => {
      jest.setSystemTime(new Date(2022, 11, 16));
      const result = puzzleIsInFuture(2022, 1);
      expect(result).toBe(false);
    });

    test('returns true - same year, day in future', () => {
      jest.setSystemTime(new Date(2022, 11, 16));
      const result = puzzleIsInFuture(2022, 18);
      expect(result).toBe(true);
    });

    // test literally every minute from UTC midnight until unlock time.
    [...Array(60 * 5).keys()].forEach((minutes) => {
      const year = 2022;
      const day = 22;
      const utcMidnightMs = new Date(year, 11, day).setUTCHours(0, 0, 0, 0);
      const systemTime = new Date(utcMidnightMs + minutes * 60000);

      test(`returns true - same day time is: ${systemTime.toISOString()}`, () => {
        jest.setSystemTime(systemTime);
        expect(puzzleIsInFuture(year, day)).toBe(true);
      });
    });

    // test literally every minute from unlock time until midnight.
    [...Array(60 * 7).keys()].forEach((minutes) => {
      const year = 2022;
      const day = 22;
      const utcUnlockTimeMs = new Date(year, 11, day).setUTCHours(5, 0, 0, 0);
      const systemTime = new Date(utcUnlockTimeMs + minutes * 60000);

      test(`returns false - same day time is: ${systemTime.toISOString()}`, () => {
        jest.setSystemTime(systemTime);
        expect(puzzleIsInFuture(year, day)).toBe(false);
      });
    });
  });

  describe('getAllPuzzlesForYear()', () => {
    test('returns expected value', () => {
      const year = 2022;
      mockValidationConfig({ days: [1, 2, 3, 4, 5], levels: [1, 2, 3] });
      const expected = [
        { year, day: 1, level: 1 },
        { year, day: 1, level: 2 },
        { year, day: 1, level: 3 },
        { year, day: 2, level: 1 },
        { year, day: 2, level: 2 },
        { year, day: 2, level: 3 },
        { year, day: 3, level: 1 },
        { year, day: 3, level: 2 },
        { year, day: 3, level: 3 },
        { year, day: 4, level: 1 },
        { year, day: 4, level: 2 },
        { year, day: 4, level: 3 },
        { year, day: 5, level: 1 },
      ];

      expect(getAllPuzzlesForYear(year)).toStrictEqual(expected);
    });
  });

  describe('getTotalPuzzleCount()', () => {
    test('calculates correctly', () => {
      const days = [1, 2, 3, 4, 5, 6];
      const levels = [1, 2, 3, 4];
      mockValidationConfig({ days, levels });
      const result = getTotalPuzzleCount(2022);
      // expect days 1-(n-1) have levels.length levels, while day n has 1 level.
      expect(result).toBe((days.length - 1) * levels.length + 1);
    });

    test.each([
      [2015, 49],
      [2024, 49],
      [2025, 23],
      [2026, 23],
    ])('year %s has %s puzzles', (year, expected) => {
      mockValidationConfig({});
      expect(getTotalPuzzleCount(year)).toBe(expected);
    });
  });

  describe('getDaysForYear()', () => {
    test.each([2015, 2020, 2024])('%s has 25 days', (year) => {
      mockValidationConfig({});
      expect(getDaysForYear(year)).toEqual(range(25));
    });

    test.each([2025, 2026])('%s has 12 days', (year) => {
      mockValidationConfig({});
      expect(getDaysForYear(year)).toEqual(range(12));
    });
  });

  describe('getAllPuzzlesForYear() twelve day events', () => {
    test('last puzzle is day 12 level 1', () => {
      mockValidationConfig({});
      const puzzles = getAllPuzzlesForYear(2026);
      expect(puzzles.at(-1)).toEqual({ year: 2026, day: 12, level: 1 });
      expect(puzzles.at(-2)).toEqual({ year: 2026, day: 11, level: 2 });
      expect(puzzles.some((x) => x.day > 12)).toBe(false);
    });
  });

  describe('puzzleHasLevel()', () => {
    test('returns true if puzzle has level', () => {
      getConfigValue.mockImplementation((key) => {
        switch (key) {
          case 'aoc.validation.days':
            return [1, 2, 3, 4, 5];
          case 'aoc.validation.levels':
            return [1, 2, 3];
          default:
            return undefined;
        }
      });
      const result = puzzleHasLevel(2022, 1, 3);
      expect(result).toBe(true);
    });

    test('returns false if puzzle does not have level', () => {
      getConfigValue.mockImplementation((key) => {
        switch (key) {
          case 'aoc.validation.days':
            return [1, 2, 3, 4, 5];
          case 'aoc.validation.levels':
            return [1, 2, 3];
          default:
            return undefined;
        }
      });
      const result = puzzleHasLevel(2022, 5, 5);
      expect(result).toBe(false);
    });
  });
});
