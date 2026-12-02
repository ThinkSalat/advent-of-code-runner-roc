# :santa: advent-of-code-runner-roc :christmas_tree:

A CLI that scaffolds, runs, times and submits [Advent of Code](https://adventofcode.com/) solutions written in [Roc](https://www.roc-lang.org).

Based on [beakerandjake/advent-of-code-runner](https://github.com/beakerandjake/advent-of-code-runner) (GPL-3.0), reworked to build and run Roc programs instead of importing JavaScript, to use pnpm, and to handle the 12-day events that started in 2025.

## :mrs_claus: Features

- Scaffolds an empty directory with a Roc solution file for every day of the event.
- Builds your solution with `roc build`, runs it, and measures how long the run takes (the build is not timed).
- Downloads and caches puzzle input files.
- Submits answers to Advent of Code, tracks them, and prevents duplicate submissions.
- Rate limits requests to the Advent of Code website.
- Tracks your progress, knows which puzzle to run next, and keeps a progress table in your README.
- Supports 2015-2026, including the 12-day events from 2025 on.

## :deer: Table of Contents

- [Requirements](#gift-requirements)
- [Installation](#milk_glass-installation)
  - [Authentication Token](#authentication-token)
- [Usage](#star2-usage)
- [Solution Files](#snowman-solution-files)
- [Caching and Files](#cloud_with_snow-caching-and-files)
- [Configuration](#christmas_tree-configuration)
- [Development](#hammer_and_wrench-development)
- [Automation Compliance](#bell-automation-compliance)

## :gift: Requirements

- [Roc](https://www.roc-lang.org/install) 0.1.0 or newer on your `PATH` (or point `AOC_ROC_COMMAND` at it).
- [Node.js](https://nodejs.org/) 18 or newer.
- [pnpm](https://pnpm.io/installation).

## :milk_glass: Installation

In an empty directory (or a freshly created git repository) run:

```
pnpm dlx github:ThinkSalat/advent-of-code-runner-roc init
```

You will be asked for the year and your authentication token, then the following is generated:

```
your-repository-folder/
├── aocr-data.json
├── inputs/
├── node_modules/
├── package.json
├── pnpm-lock.yaml
├── README.md
├── src/
│   ├── Day01.roc
│   ├── Day02.roc
│   ├── ...
│   └── Day12.roc       (Day25.roc for 2015-2024)
├── .env
└── .gitignore
```

The project's `package.json` depends on `github:ThinkSalat/advent-of-code-runner-roc`, so `pnpm install` in a clone of your solutions repository installs the runner too.

### Authentication Token

Advent of Code generates puzzle inputs unique to your account. To download inputs and submit answers this CLI needs your Advent of Code session token, which it stores in the `.env` file of your project. That file **must not** be committed; the generated `.gitignore` already ignores it.

To find the token, sign in to [Advent of Code](https://adventofcode.com/), open your browser's developer tools, find the cookies for adventofcode.com and copy the value of the `session` cookie. You can change it later with `pnpm auth`.

## :star2: Usage

Run these from the root of your solutions repository. A `solve` or `submit` that is taking too long can be cancelled with `Ctrl + c`.

| Command | What it does |
| --- | --- |
| `pnpm solve` | Builds and runs the next puzzle you haven't solved. |
| `pnpm solve [day] [level]` | Builds and runs a specific puzzle (level defaults to 1), e.g. `pnpm solve 4 2`. |
| `pnpm submit` | Runs the next unsolved puzzle and submits the answer. |
| `pnpm submit [day] [level]` | Runs and submits a specific puzzle, e.g. `pnpm submit 3 2`. |
| `pnpm stats` | Prints your progress table. `pnpm stats --save` also writes it to your README. |
| `pnpm auth` | Updates the authentication token stored in `.env`. |
| `pnpm run import <day> <level> <answer>` | Records an answer you got right outside this CLI. Add `--no-confirm` to skip the prompt; wrap answers with spaces in quotes, and use `--` before negative numbers (`pnpm run import -- 1 1 -12345`). |
| `pnpm run help` | Prints the CLI help. |

`import` and `help` need `pnpm run` because `pnpm import` and `pnpm help` are built-in pnpm commands.

Level two of a puzzle can only be solved once level one has been answered correctly, and the last day of each event has a single level.

## :snowman: Solution Files

Each day is a Roc module at `src/DayXX.roc` with a `level_one` and a `level_two` function. Each takes your puzzle input as a `Str` and returns the answer:

```roc
## Day 1: https://adventofcode.com/2026/day/1
Day01 := [].{
	level_one = |input| {
		numbers = input.split_on("\n").map_try(U64.from_str) ?? crash "bad input"
		numbers.sum()
	}

	level_two = |_input| ""
}

expect Day01.level_one("1\n2\n3") == 6
```

- `input` is your puzzle input without its final newline.
- Return the answer as any value with a `to_str` method, such as a `Str` or a number. An empty string counts as "not solved yet" and is never submitted.
- The module name must match the file name (`Day01` in `Day01.roc`).
- Use `dbg` to print while debugging. Its output is shown in your terminal.
- Without annotations, some type errors (such as calling a method `Str` doesn't have on `input`) are reported where the runner calls your function, in `src/.aocr-DayXX-N.roc`. Annotate the function (`level_one : Str -> _`) to have them reported in your file.
- Add `expect`s below the module and run them with `roc test src/Day01.roc`.

How the runner runs your solution:

1. It writes a small program next to your file (`src/.aocr-Day01-1.roc`) that reads the input, calls the level's function and prints the answer. It's deleted after the build and ignored in source control.
2. It compiles that program with `roc build --opt=speed` into `.aocr-build/`, so compiler errors point at your file.
3. Only the call to your function is timed, not the build, the process start-up or reading the input.
4. Compile errors, `crash`es and an empty answer are reported as errors.

## :cloud_with_snow: Caching and Files

- `inputs/`: downloaded puzzle inputs, fetched once and cached. Delete a file to download it again. Ignored in source control.
- `.aocr-build/`: compiled solutions. Ignored in source control.
- `aocr-data.json`: your progress: submitted answers and fastest runtimes. Commit it, and don't edit it by hand.
- `.ratelimits.json`: when the website was last contacted, used for rate limiting. Ignored in source control.
- `.env`: your authentication token and settings. **Never commit it.**
- `README.md`: the CLI keeps your progress table between the `START_AUTOGENERATED_COMPLETION_PROGRESS_SECTION` and `END_AUTOGENERATED_COMPLETION_PROGRESS_SECTION` comments. Don't remove them.

## :christmas_tree: Configuration

Set these in your project's `.env` file (or the environment):

| Option | Accepted values | Default | Effect |
| --- | --- | --- | --- |
| `AOC_ROC_COMMAND` | path or command | `roc` | The Roc executable used to build solutions. |
| `AOC_ROC_OPT` | `speed`, `size`, `dev`, `interpreter` | `speed` | `roc build` optimization. `dev` builds faster but the code runs slower. |
| `AOC_DISABLE_README_AUTO_SAVE_PROGRESS` | see [yn](https://www.npmjs.com/package/yn) | `false` | Stop `solve` and `submit` from updating the README progress table (`stats --save` still works). |
| `AOC_SUPPRESS_FESTIVE` | see [yn](https://www.npmjs.com/package/yn) | `false` | No emojis in the output. |
| `AOC_SUPPRESS_TITLE` | see [yn](https://www.npmjs.com/package/yn) | `false` | No title box in the output. |
| `AOC_LOG_LEVEL` | `error`, `warn`, `info`, `verbose`, `debug`, `silly` | `warn` | Logging verbosity. |
| `AOC_RUNNER_SOURCE` | pnpm dependency spec | `github:ThinkSalat/advent-of-code-runner-roc` | What `init` writes as the runner dependency, e.g. `link:../advent-of-code-runner-roc` to develop against a local checkout. |

## :hammer_and_wrench: Development

```
pnpm install
pnpm test
pnpm lint
pnpm prettier
```

The Roc solution templates live in `templates/template-solution.roc` and `templates/template-solution-last-day.roc`. The program generated around a solution is built by `createEntrySource` in [solutionRunner.js](src/solutions/solutionRunner.js).

## :bell: Automation Compliance

This CLI follows the automation guidelines on the /r/adventofcode [community wiki](https://www.reddit.com/r/adventofcode/wiki/faqs/automation/):

- Outbound calls are throttled to one every five minutes ([rateLimitDecorator.js](src/api/rateLimitDecorator.js)).
- Inputs are downloaded once and cached locally ([getPuzzleInput.js](src/inputs/getPuzzleInput.js)).
- The User-Agent header is set to `https://github.com/ThinkSalat/advent-of-code-runner-roc` ([config.js](src/config.js)).
- Submitted answers are tracked per puzzle and duplicate submissions are prevented ([submit.js](src/commands/submit.js)).

## License

GPL-3.0-or-later, the same as the original [advent-of-code-runner](https://github.com/beakerandjake/advent-of-code-runner) by beakerandjake. See [LICENSE](LICENSE).
