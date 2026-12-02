app [main!] {
	aoc: "https://github.com/ThinkSalat/advent-of-code-runner-roc/releases/download/aoc-package-0.1.0/H8mj26b17vFWXvzwTVMmog4y9tmeV6QScGe1oZYuiDr8.tar.zst",
	pf: platform "https://github.com/roc-lang/basic-cli/releases/download/0.28.1/7brgwR8YUqfeGrkdfF1V4GPPN7DnP7ftqub9KcrTEZtr.tar.zst",
}

import aoc.AoC

## Day {{day}}: https://adventofcode.com/{{year}}/day/{{day}}
main! = |args| AoC.solve!(args, [level_one, level_two])

level_one : Str -> Try(Str, _)
level_one = |_input| Err(NotImplemented)

level_two : Str -> Try(Str, _)
level_two = |_input| Err(NotImplemented)
