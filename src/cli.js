'use strict';
// Command line entry. Exit codes: 0 ok, 1 findings or failed run, 2 usage or file error.
const fs = require('node:fs');
const path = require('node:path');
const { toArduino } = require('./arduino');
const { checkMachine, hasError, count, summaryLine, findingLine } = require('./checks');
const { LoadError, loadMachine, readText } = require('./loader');
const { toMermaid } = require('./mermaid');
const { parseScript, validateScript, runScript, traceLine } = require('./script');
const { dumps, fmt1 } = require('./pyfmt');

class UsageError extends Error {}

const COMMANDS = {
  check: { help: 'static checks', args: ['machine'], flags: ['--strict'], opts: { '--format': ['text', 'json'] } },
  mermaid: { help: 'print a Mermaid stateDiagram-v2', args: ['machine'], flags: ['--mark-unreachable'], opts: { '--out': null } },
  arduino: { help: 'print an Arduino sketch', args: ['machine'], flags: ['--no-serial'], opts: { '--out': null } },
  simulate: {
    help: 'run an event script', args: ['machine', 'script'], flags: ['--strict-events'],
    opts: { '--format': ['text', 'json'], '--min-coverage': 'float' },
  },
  demo: { help: 'run the sample machine, the sample script and the defect sample', args: [], flags: [], opts: {} },
};

const USAGE = 'usage: state_machine_trainer {' + Object.keys(COMMANDS).join(',') + '} ...';

// Match an option name, allowing a unique prefix like argparse does.
function matchOption(spec, name) {
  const all = ['-h', '--help', ...spec.flags, ...Object.keys(spec.opts)];
  if (all.includes(name)) return name;
  const hits = all.filter((o) => o.startsWith('--') && o.startsWith(name) && name.startsWith('--'));
  if (hits.length === 1) return hits[0];
  throw new UsageError(hits.length ? `ambiguous option: ${name}` : `unrecognized arguments: ${name}`);
}

function parseArgs(argv) {
  if (!argv.length) throw new UsageError('the following arguments are required: cmd');
  const cmd = argv[0];
  const spec = COMMANDS[cmd];
  if (!spec) throw new UsageError(`argument cmd: invalid choice: '${cmd}'`);
  const a = { cmd, strict: false, markUnreachable: false, noSerial: false, strictEvents: false,
    format: 'text', out: null, minCoverage: null, positional: [], help: false };
  const looksNumeric = (s) => /^-\d+\.?\d*$|^-\.\d+$/.test(s);
  for (let i = 1; i < argv.length; i++) {
    let tok = argv[i];
    if (!tok.startsWith('-') || tok === '-' || looksNumeric(tok)) {
      a.positional.push(tok);
      continue;
    }
    let inline = null;
    const eq = tok.indexOf('=');
    if (tok.startsWith('--') && eq > 0) {
      inline = tok.slice(eq + 1);
      tok = tok.slice(0, eq);
    }
    const name = matchOption(spec, tok);
    if (name === '-h' || name === '--help') {
      a.help = true;
    } else if (spec.flags.includes(name)) {
      if (inline !== null) throw new UsageError(`argument ${name}: ignored explicit argument '${inline}'`);
      if (name === '--strict') a.strict = true;
      if (name === '--mark-unreachable') a.markUnreachable = true;
      if (name === '--no-serial') a.noSerial = true;
      if (name === '--strict-events') a.strictEvents = true;
    } else {
      let val = inline;
      if (val === null) {
        const next = argv[i + 1];
        if (next === undefined || (next.startsWith('-') && !looksNumeric(next))) {
          throw new UsageError(`argument ${name}: expected one argument`);
        }
        val = next;
        i++;
      }
      const kind = spec.opts[name];
      if (Array.isArray(kind) && !kind.includes(val)) {
        throw new UsageError(`argument ${name}: invalid choice: '${val}' (choose from ${kind.map((k) => `'${k}'`).join(', ')})`);
      }
      if (kind === 'float') {
        const n = Number(val);
        if (val.trim() === '' || Number.isNaN(n)) throw new UsageError(`argument ${name}: invalid float value: '${val}'`);
        a.minCoverage = n;
      } else if (name === '--format') a.format = val;
      else a.out = val;
    }
  }
  if (!a.help && a.positional.length < spec.args.length) {
    throw new UsageError(`the following arguments are required: ${spec.args.slice(a.positional.length).join(', ')}`);
  }
  if (a.positional.length > spec.args.length) {
    throw new UsageError(`unrecognized arguments: ${a.positional.slice(spec.args.length).join(' ')}`);
  }
  [a.machine, a.script] = a.positional;
  return a;
}

function emit(io, text, out) {
  if (out) {
    const folder = path.dirname(out);
    if (folder) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(out, text, { encoding: 'utf8' }); // no newline conversion: LF stays LF
  } else {
    io.out(text);
  }
}

function findingsJson(findings) {
  return {
    findings: findings.map((f) => ({ id: f.id, severity: f.severity, message: f.message })),
    ...count(findings),
  };
}

function cmdCheck(a, io) {
  const findings = checkMachine(loadMachine(a.machine));
  if (a.format === 'json') {
    io.out(dumps(findingsJson(findings)) + '\n');
  } else {
    for (const f of findings) io.out(findingLine(f) + '\n');
    io.out(summaryLine(findings) + '\n');
  }
  return hasError(findings, a.strict) ? 1 : 0;
}

// Load and check. Return the machine, or null after printing the findings to stderr.
function gate(a, io) {
  const m = loadMachine(a.machine);
  const findings = checkMachine(m);
  if (!hasError(findings)) return m;
  for (const f of findings) io.err(findingLine(f) + '\n');
  io.err(summaryLine(findings) + '\n');
  return null;
}

function cmdMermaid(a, io) {
  const m = gate(a, io);
  if (m === null) return 1;
  emit(io, toMermaid(m, a.markUnreachable), a.out);
  return 0;
}

function cmdArduino(a, io) {
  const m = gate(a, io);
  if (m === null) return 1;
  emit(io, toArduino(m, !a.noSerial), a.out);
  return 0;
}

function cmdSimulate(a, io) {
  const m = loadMachine(a.machine);
  const text = readText(a.script);
  const findings = checkMachine(m);
  const asJson = a.format === 'json';
  const result = { check: findingsJson(findings) };
  if (!asJson) {
    for (const f of findings) io.out(findingLine(f) + '\n');
    io.out('check: ' + summaryLine(findings) + '\n');
  }
  if (hasError(findings)) {
    if (asJson) io.out(dumps(result) + '\n');
    return 1;
  }

  const parsed = parseScript(text);
  const valid = validateScript(m, parsed.cmds);
  const pre = [...parsed.bad, ...valid.bad].sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const run = runScript(m, valid.good, a.strictEvents);
  const problems = [...pre, ...run.findings];
  const cov = run.coverage;
  const low = [];
  if (a.minCoverage !== null) {
    for (const label of ['states', 'transitions']) {
      if (Number(cov[label + '_pct']) < a.minCoverage) low.push(`${label} ${cov[label + '_pct']}%`);
    }
  }
  const failed = problems.some((f) => f.severity === 'error') || low.length > 0;

  if (asJson) {
    Object.assign(result, {
      trace: run.trace, script_findings: findingsJson(problems).findings,
      expect: { passed: run.passed, total: run.total },
      coverage: cov, end_state: run.end_state, end_time: run.end_time,
      coverage_below_min: low, ok: !failed,
    });
    io.out(dumps(result) + '\n');
    return failed ? 1 : 0;
  }

  for (const f of pre) io.out(findingLine(f) + '\n');
  for (const e of run.trace) io.out(traceLine(e) + '\n');
  for (const f of run.findings) io.out(findingLine(f) + '\n');
  io.out(`expect: ${run.passed}/${run.total} pass\n`);
  io.out(`states ${cov.states_visited}/${cov.states_total} ${cov.states_pct}%\n`);
  io.out(`transitions ${cov.transitions_fired}/${cov.transitions_total} ${cov.transitions_pct}%\n`);
  io.out('never fired: ' + (cov.never_fired.join(', ') || 'none') + '\n');
  if (cov.never_visited.length) io.out('never visited: ' + cov.never_visited.join(', ') + '\n');
  if (low.length) io.out(`coverage below ${fmt1(a.minCoverage)}%: ${low.join(', ')}\n`);
  return failed ? 1 : 0;
}

const SAMPLES = path.join(__dirname, '..', 'samples');

// Run the main commands on the sample data. Exit 0 by design, even though the defect sample has findings.
function cmdDemo(a, io) {
  const run = (title, fn, args) => {
    io.out(`== ${title}\n`);
    return fn(args, io);
  };
  const m = path.join(SAMPLES, 'crossing.json');
  run('check samples/crossing.json', cmdCheck, { machine: m, format: 'text', strict: false });
  run('simulate samples/crossing.json samples/crossing.script', cmdSimulate, {
    machine: m, script: path.join(SAMPLES, 'crossing.script'), format: 'text', strictEvents: false, minCoverage: null,
  });
  const code = run('check samples/defects/bad_machine.json (planted defects)', cmdCheck, {
    machine: path.join(SAMPLES, 'defects', 'bad_machine.json'), format: 'text', strict: false,
  });
  io.out(`defect sample exit code: ${code} (expected 1)\n`);
  return 0;
}

const HANDLERS = { check: cmdCheck, mermaid: cmdMermaid, arduino: cmdArduino, simulate: cmdSimulate, demo: cmdDemo };

const defaultIo = {
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
};

function main(argv, io = defaultIo) {
  let a;
  try {
    a = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    io.err(`${USAGE}\nstate_machine_trainer: error: ${err.message}\n`);
    return 2;
  }
  if (a.help) {
    io.out(`${USAGE}\n`);
    return 0;
  }
  try {
    return HANDLERS[a.cmd](a, io);
  } catch (err) {
    if (!(err instanceof LoadError)) throw err;
    io.err(`error: ${err.message}\n`);
    return 2;
  }
}

module.exports = { main, parseArgs };
