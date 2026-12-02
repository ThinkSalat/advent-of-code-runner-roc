## Contains solutions for Day {{day}}
## Puzzle Description: https://adventofcode.com/{{year}}/day/{{day}}
##
## The runner builds this file and runs it once per level as `<program> <level>`,
## with your puzzle input on stdin. The last line printed to stdout is your
## answer; anything printed before it is shown as a log message.
app [main!] {
	pf: platform "https://github.com/roc-lang/basic-cli/releases/download/0.28.1/7brgwR8YUqfeGrkdfF1V4GPPN7DnP7ftqub9KcrTEZtr.tar.zst",
}

import pf.OsStr
import pf.Stdin
import pf.Stdout

main! : List(OsStr) => Try({}, _)
main! = |args| {
	bytes = Stdin.read_to_end!()?
	input = Str.from_utf8(bytes) ? |err| InvalidUtf8(err)
	puzzle = { input, lines: input.trim_end().split_on("\n") }
	# The level is the last argument (Windows omits the program name from `args`).
	level = args.last().map_ok(OsStr.display) ?? ""
	answer = match level {
		"1" => level_one(puzzle)
		"2" => level_two(puzzle)
		_ => return Err(UnknownLevel(level))
	}
	Stdout.line!(answer)
}

Puzzle : { input : Str, lines : List(Str) }

## Returns the solution for level one of this puzzle.
## `puzzle.input` is the original, unparsed input; `puzzle.lines` is the input
## split on new lines. Rename `_puzzle` to `puzzle` once you use it.
level_one : Puzzle -> Str
level_one = |_puzzle| {
	# your code here
	""
}

## Returns the solution for level two of this puzzle.
## `puzzle.input` is the original, unparsed input; `puzzle.lines` is the input
## split on new lines. Rename `_puzzle` to `puzzle` once you use it.
level_two : Puzzle -> Str
level_two = |_puzzle| {
	# your code here
	""
}
