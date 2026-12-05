# state-machine-trainer-js

[![ci](https://github.com/andrew-myers-collab/state-machine-trainer-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/state-machine-trainer-js/actions/workflows/ci.yml)

Hand-written state machines for small controllers often have states that nothing can reach, two transitions that fight over one event, and a diagram that no longer matches the code. This tool reads one JSON state machine definition, checks it, draws it as a Mermaid diagram, generates Arduino code from the same file, and runs event scripts in a simulator that prints a trace and coverage. This is a JavaScript port (Node 22, no dependencies) of `state-machine-trainer`, a Python tool. It has the same rules, rule IDs, rounding, and exit codes. It gives the same output on the same data, so a reader can compare the two implementations.

## Quick start

```
node bin/cli.js demo
node bin/cli.js check    samples/crossing.json
node bin/cli.js simulate samples/crossing.json samples/crossing.script
node bin/cli.js mermaid  samples/crossing.json
node bin/cli.js arduino  samples/crossing.json --out crossing.ino
node --test
```

Exit codes: 0 ok, 1 an error finding or a failed run, 2 usage or file error. `mermaid` and `arduino` print nothing and exit 1 when `check` finds an error (the findings go to stderr). `check --strict` also fails on warnings. `simulate --strict-events` makes an ignored event an error. `simulate --min-coverage PCT` fails when state coverage or transition coverage is below PCT. `--format json` is available on `check` and `simulate`.

`demo` is the only command that the original does not have. It runs `check` and `simulate` on the clean sample and `check` on the defect sample. It exits 0 by design.

## Machine JSON reference

All names match `^[A-Za-z_][A-Za-z0-9_]*$`.

- `name` (string, required): machine name.
- `initial` (string): the start state.
- `vars` (object): boolean variables with their start value, for example `{"ped_waiting": false}`.
- `events` (list of strings): every event name that scripts and transitions may use.
- `states` (list, required): each has `name`, `entry` (list of actions, default empty), `exit` (list, default empty), `final` (bool, default false).
- `transitions` (list): each has `id` (default `T<index from 1>`), `from`, exactly one of `event` or `after_ms` (integer above 0), `guard` (optional, `VAR` or `!VAR`), `actions` (list), `to` (optional; leave it out for an internal transition).
- Actions: `set:VAR`, `clear:VAR`, or a plain name. A plain name is a stub that does nothing in the simulator and becomes an empty C function in the sketch.

## Script commands

One command per line. `#` starts a comment. Blank lines are ignored.

- `event NAME` sends an event.
- `tick MS` advances the virtual clock by MS milliseconds (integer, 0 or more).
- `set VAR true|false` changes a variable.
- `expect STATE` checks the current state.

## Semantics

1. Start: time 0, state = `initial`, run its entry actions.
2. `event E`: take the transitions from the current state with event E in file order. The first one whose guard is true fires. If none match, the event is ignored (SIM002, info).
3. An external transition (has `to`, including a self transition) runs the exit actions of the source state, then the transition actions, then the entry actions of the target. It sets the state and restarts the timer. An internal transition runs only its own actions and does not restart the timer.
4. `tick N`: find, among the timeout transitions of the current state whose guard is true, the earliest deadline (`entered_at + after_ms`) that is not later than the target time. Ties go to file order. Move the clock to that deadline and fire it. Repeat. When nothing is due, the clock moves to the target. A tick fires at most 10 000 transitions (SIM005).
5. Guards are read when they are checked, so a `set` or an action that changes a variable changes which timeout is due.
6. Coverage: states visited / total, and distinct transition ids fired / total.

## Checks

| ID | Severity | Fires when |
|---|---|---|
| SMT001 | error | `initial` is missing or is not a state |
| SMT002 | error | `from` or `to` names an unknown state |
| SMT003 | error | a transition `event` is not in `events` |
| SMT004 | error | a guard or a `set:`/`clear:` names an undeclared variable |
| SMT005 | error | duplicate state, event, variable, or transition id |
| SMT006 | error | two transitions share `from`, trigger, and guard (no guard counts as the same) |
| SMT007 | warning | same `from` and trigger, guards that can overlap (only `X` and `!X` are exclusive) |
| SMT010 | warning | no path from the initial state (guards are ignored, so "no path can exist") |
| SMT011 | warning | a non-final state has no outgoing external transition |
| SMT012 | warning | a final state has outgoing transitions |
| SMT013 | warning | a declared event or variable is not used |
| SMT014 | info | no final state can be reached from the state (only when the machine has a final state) |
| SMT015 | error | both or neither of `event` and `after_ms`, or `after_ms` is not an integer above 0 |
| SMT016 | error | a name fails the identifier pattern, is a C keyword, or is `setup`, `loop`, `millis`, `Serial` |
| SIM001 | error | `expect` does not match the state |
| SIM002 | info | an event was ignored (error with `--strict-events`) |
| SIM003 | error | the script names an unknown event, state, or variable |
| SIM004 | error | a script line is not valid |
| SIM005 | error | one tick passed the fire cap |

## Sample output

`node bin/cli.js check samples/defects/bad_machine.json` (exit 1):

```
SMT002 error    transition T3: to GHOST is not a state
SMT006 error    transitions T1 and T2: same trigger and same guard from RED
SMT010 warning  state ORPHAN: no path from initial state RED
SMT011 warning  state STUCK: no outgoing external transition
SMT013 warning  event UNUSED_EV is declared but no transition uses it
SMT015 error    transition T4: after_ms must be an integer above 0
SMT016 error    state name '2FAST' does not match the identifier pattern
errors 4  warnings 3  info 0
```

`node bin/cli.js simulate samples/crossing.json samples/crossing.script` (exit 0):

```
check: errors 0  warnings 0  info 0
t=     0  RED  (initial)
t=  4000  RED -> GREEN        T1  after 4000 ms
t=  5000  GREEN (internal)    T6  PED_BUTTON
t=  9000  GREEN -> YELLOW     T5  after 5000 ms
t= 11000  YELLOW -> RED       T8  after 2000 ms
t= 15000  RED -> WALK         T2  after 4000 ms
t= 21000  WALK -> RED         T11  after 6000 ms
t= 21000  RED -> FAULT_FLASH  T4  FAULT
t= 21000  FAULT_FLASH -> RED  T13  RESET
expect: 8/8 pass
states 5/6 83.3%
transitions 8/14 57.1%
never fired: T3, T7, T9, T10, T12, T14
never visited: OFF
```

`node bin/cli.js mermaid samples/crossing.json` prints a `stateDiagram-v2` block. `node bin/cli.js arduino samples/crossing.json` prints a sketch. The state machine part is plain C99 and sits outside `#ifdef ARDUINO`. `setup()`, `loop()`, and the serial line reader (one event name per line) sit inside it. The files `samples/expected/crossing.mmd` and `samples/expected/crossing.ino` hold the full text.

## Design notes

- Guards are ignored for reachability. SMT010 means "no path can exist", not "a path is certain".
- The simulator uses a virtual clock. The sketch uses `millis()` with the wrap-safe form `(unsigned long)(millis() - entered_at) >= N`. The sketch sets `entered_at` when `loop()` runs, so on a board a chain of timeouts drifts by the loop time. The simulator has no such drift.
- A self transition (`from` = `to`) runs exit and entry actions and restarts the timer. An internal transition (no `to`) does neither. An internal timeout transition never restarts its own timer, so it fires again and again until the fire cap stops it.
- `mermaid` and `arduino` come from the same file that `check` and `simulate` use, so the diagram, the sketch, and the simulation cannot drift apart.
- Output is byte-stable: the same input gives the same text.
- This tool checks the items in the table above. It does not prove a machine correct. Do not use the sketch in a safety function.
- Code layout: one CommonJS module for each concern in `src/` (loader, checks, simulator, script, mermaid, arduino, cli). Machines and findings are plain objects. The CLI takes an `io` object, so tests call it in process.
- Python semantics that the port keeps on purpose: duplicate keys in `vars` are reported (SMT005), a JSON number that has a dot or an exponent is not an integer (so `"after_ms": 3000.0` gives SMT015), percent values with an exact tie round to even (6.25 prints as 6.2), and the JSON report is ASCII only with two-space indent.

## Differences from the original

- Not ported: nothing. All four commands (`check`, `mermaid`, `arduino`, `simulate`), all options, and all rule IDs (SMT001 to SMT016, SIM001 to SIM005) are ported. The original has no HTML or SVG output.
- Added: the `demo` command (the original has none).
- Python 3 is not needed. There is no `python -m` entry point. Use `node bin/cli.js`.
- Text of the "bad JSON" error comes from the JavaScript JSON parser, so it differs from the Python text. The exit code (2) is the same.
- The usage text for a wrong command line is shorter than the argparse text of the original. The exit code (2) is the same. There is no per-command `--help` text.
- The original test suite (50 unit tests) is not copied. The port has its own tests and golden files from the original.
- Integers larger than 2^53 in `after_ms` or `tick` lose precision. Python has no such limit.

## Limits

- Flat machines only: no composite states, parallel regions, history states, or deferred events.
- A guard is one variable or its negation. There are no `and`/`or` expressions and no numbers.
- No SCXML or UML XMI import or export, and no image rendering of the diagram.
- CI does not compile the sketch. The original CI checked the C99 part with `gcc -fsyntax-only`; this port does not.
- No interrupts or real-time scheduling.

## Tests and CI

`node --test` runs the unit tests and one test for each golden case in `golden/` (see `golden/README.md`). The CI workflow runs the tests and the demo on ubuntu-latest and windows-latest.

## References

- OMG, Unified Modeling Language (UML) 2.5.1, formal/17-12-05, December 2017: external and internal transitions, entry and exit order, run to completion, final states.
- W3C, State Chart XML (SCXML), Recommendation, 1 September 2015: document-order transition selection. This tool does not read or write SCXML.
- D. Harel, "Statecharts: A visual formalism for complex systems," Science of Computer Programming 8(3), 1987, pp. 231-274.
- G. H. Mealy, "A method for synthesizing sequential circuits," Bell System Technical Journal 34(5), 1955, pp. 1045-1079: actions on transitions.
- Mermaid documentation, State diagrams (`stateDiagram-v2`), mermaid.js.org.
- Arduino language reference, `millis()`, docs.arduino.cc.

All data is synthetic.

## License

MIT. See `LICENSE`.
