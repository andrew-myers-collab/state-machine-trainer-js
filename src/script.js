'use strict';
// Parse and run event scripts.
const { finding } = require('./checks');
const { Simulator, FireCapError } = require('./simulator');

// Same line breaks as Python str.splitlines().
const LINE_BREAK = new RegExp('\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]');
function splitLines(text) {
  const lines = text.split(LINE_BREAK);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// Return the commands and the SIM004 findings (with line numbers).
function parseScript(text) {
  const cmds = [];
  const bad = [];
  splitLines(text).forEach((raw, idx) => {
    const no = idx + 1;
    const body = raw.split('#', 1)[0].trim();
    if (!body) return;
    const p = body.split(/\s+/);
    const ok =
      ((p[0] === 'event' || p[0] === 'expect') && p.length === 2) ||
      (p[0] === 'tick' && p.length === 2 && /^[0-9]+$/.test(p[1])) ||
      (p[0] === 'set' && p.length === 3 && (p[2] === 'true' || p[2] === 'false'));
    if (ok) cmds.push({ line: no, op: p[0], args: p.slice(1) });
    else bad.push([no, finding('SIM004', 'error', `line ${no}: bad line: ${body}`)]);
  });
  return { cmds, bad };
}

// Return the runnable commands and the SIM003 findings.
function validateScript(m, cmds) {
  const pools = {
    event: ['event', new Set(m.events)],
    expect: ['state', new Set(m.states.map((s) => s.name))],
    set: ['variable', new Set(m.variables.keys())],
  };
  const good = [];
  const bad = [];
  for (const c of cmds) {
    const pool = pools[c.op];
    if (pool && !pool[1].has(c.args[0])) {
      bad.push([c.line, finding('SIM003', 'error', `line ${c.line}: unknown ${pool[0]} ${c.args[0]}`)]);
    } else {
      good.push(c);
    }
  }
  return { good, bad };
}

// Run valid commands. Return trace, findings, expect counts and coverage.
function runScript(m, cmds, strictEvents = false) {
  const sim = new Simulator(m);
  const findings = [];
  let passed = 0;
  let total = 0;
  for (const c of cmds) {
    if (c.op === 'event') {
      if (!sim.event(c.args[0])) {
        findings.push(finding('SIM002', strictEvents ? 'error' : 'info',
          `line ${c.line}: event ${c.args[0]} ignored in state ${sim.state}`));
      }
    } else if (c.op === 'tick') {
      try {
        sim.tick(Number(c.args[0]));
      } catch (err) {
        if (!(err instanceof FireCapError)) throw err;
        findings.push(finding('SIM005', 'error', `line ${c.line}: ${err.message}`));
      }
    } else if (c.op === 'set') {
      sim.setVar(c.args[0], c.args[1] === 'true');
    } else {
      total += 1;
      if (sim.state === c.args[0]) passed += 1;
      else findings.push(finding('SIM001', 'error', `line ${c.line}: expect ${c.args[0]}, actual ${sim.state}`));
    }
  }
  return {
    trace: sim.trace, findings, passed, total,
    coverage: sim.coverage(), end_state: sim.state, end_time: sim.t,
  };
}

function traceLine(e) {
  const head = `t=${String(e.t).padStart(6)}  `;
  if (e.kind === 'initial') return `${head}${e.to}  (initial)`;
  if (e.kind === 'ignored') return `${head}${e.from}  (ignored)  ${e.why}`;
  const left = e.kind === 'fire' ? `${e.from} -> ${e.to}` : `${e.from} (internal)`;
  return `${head}${left.padEnd(18)}  ${e.id}  ${e.why}`;
}

module.exports = { parseScript, validateScript, runScript, traceLine, splitLines };
