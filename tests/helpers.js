'use strict';
const path = require('node:path');
const { parseJson, parseMachine } = require('../src/loader');
const { main } = require('../src/cli');

const ROOT = path.join(__dirname, '..');
const sample = (...p) => path.join(ROOT, 'samples', ...p);

// Build a transition document. Only the given keys are set.
function tr(src, o = {}) {
  const d = { from: src };
  for (const k of ['id', 'event', 'after_ms', 'guard', 'to']) if (o[k] !== undefined) d[k] = o[k];
  d.actions = o.actions || [];
  return d;
}

// Build a machine from a few options. Goes through the real JSON loader.
function mk({ states = ['A', 'B'], transitions = [], events = ['E'], vars = { v: false }, initial = 'A',
  finals = [], statesRaw = null } = {}) {
  const doc = {
    name: 't', initial, vars, events,
    states: statesRaw || states.map((s) => ({ name: s, final: finals.includes(s) })),
    transitions,
  };
  return parseMachine(parseJson(JSON.stringify(doc)));
}

// Run the CLI in process. Return the exit code and both streams.
function runCli(...argv) {
  let out = '';
  let err = '';
  const code = main(argv, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

const ids = (findings) => findings.map((f) => f.id);

module.exports = { ROOT, sample, tr, mk, runCli, ids };
