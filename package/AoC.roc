import pf.Duration
import pf.Monotonic
import pf.OsStr
import pf.Stdin
import pf.Stdout

## Runs the solutions for one day of Advent of Code.
AoC :: [].{

	## Reads the puzzle input from stdin and runs the day's solutions, given in
	## level order: `[level_one, level_two]` (or `[level_one]` on the last day).
	##
	## With no arguments it runs every level and prints each answer with how
	## long it took:
	##
	## ```sh
	## roc src/day_01.roc < inputs/2026_01.txt
	## ```
	##
	## With a level argument (`1` or `2`) it runs only that level and prints how
	## long the solution took in nanoseconds, then the answer, each on its own
	## line. This is what advent-of-code-runner-roc reads.
	solve! : List(OsStr), List((Str -> Try(Str, err))) => Try({}, _)
	solve! = |args, levels|
		match args.map(OsStr.display) {
			[] => {
				input = read_input!()?
				var $level = 1.U64
				for solution in levels {
					(result, runtime) = run!(solution, input)
					match result {
						Ok(answer) => Stdout.line!("Level ${$level.to_str()}: ${answer} (${runtime.to_str()})")?
						Err(err) => Stdout.line!("Level ${$level.to_str()} failed: ${Str.inspect(err)}")?
					}
					$level = $level + 1
				}
				Ok({})
			}

			[level] => {
				solution = level_solution(levels, level) ? |_| UnknownLevel(level)
				input = read_input!()?
				(result, runtime) = run!(solution, input)
				answer = result ? |err| LevelFailed(err)
				Stdout.line!(runtime.to_nanos().to_str())?
				Stdout.line!(answer)
			}

			_ => Err(Usage("Pass no arguments to run every level, or the level to run"))
		}
}

read_input! : () => Try(Str, _)
read_input! = || Str.from_utf8(Stdin.read_to_end!()?)

level_solution : List(a), Str -> Try(a, [InvalidLevel])
level_solution = |levels, level| {
	number = U64.from_str(level) ? |_| InvalidLevel
	if number == 0 {
		Err(InvalidLevel)
	} else {
		levels.get(number - 1).map_err(|_| InvalidLevel)
	}
}

## Runs a solution and measures how long it took.
run! : (Str -> Try(Str, err)), Str => (Try(Str, err), Duration)
run! = |solution, input| {
	start = Monotonic.now!()
	result = solution(input)
	(result, start.elapsed!())
}

expect level_solution(["a", "b"], "1") == Ok("a")
expect level_solution(["a", "b"], "2") == Ok("b")
expect level_solution(["a"], "2") == Err(InvalidLevel)
expect level_solution(["a"], "0") == Err(InvalidLevel)
expect level_solution(["a"], "x") == Err(InvalidLevel)
