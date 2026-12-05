# Golden files

Each case in `cases.json` has a command (`args`, run with this folder as the working directory), the exit code of the original, and the text that the original printed in `expected/<name>.out` (standard output) and `expected/<name>.err` (standard error, only when not empty).

The original `state-machine-trainer` (Python) ran each command on the synthetic inputs in `inputs/`. The files in `expected/` are its unchanged output, with CRLF changed to LF. `tests/golden.test.js` runs the port on each case and compares both streams and the exit code.

Inputs `crossing.*`, `bad_machine.json`, and `bad.script` are the samples of the original. The other files are small synthetic machines made for edge cases: overlapping guards, a final state with outgoing transitions, duplicate variable keys, float and string delays, timeout ties, ignored events, bad script lines, and an empty script.

One case is not stored: a tick that passes the fire cap (SIM005). The original output is about 900 KB as text. It was compared with the port output once, byte for byte, and `tests/simulator.test.js` checks the fire cap rule with assertions.

All data is synthetic.
