'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Simulator } = require('../src/simulator');
const { parseScript, validateScript, runScript, traceLine, splitLines } = require('../src/script');
const { pct, fmt1 } = require('../src/pyfmt');
const { mk, tr } = require('./helpers');

const run = (m, text, strict = false) => {
  const p = parseScript(text);
  const v = validateScript(m, p.cmds);
  return { p, v, r: runScript(m, v.good, strict) };
};

test('an external transition runs exit, actions, then entry', () => {
  const m = mk({
    statesRaw: [{ name: 'A', exit: ['x1'] }, { name: 'B', entry: ['e1'] }],
    transitions: [tr('A', { event: 'E', to: 'B', actions: ['mid'] })],
  });
  const s = new Simulator(m);
  s.event('E');
  assert.deepEqual(s.actionsRun, ['x1', 'mid', 'e1']);
});

test('an internal transition keeps the state and the timer', () => {
  const m = mk({ transitions: [tr('A', { event: 'E', actions: ['set:v'] })] });
  const s = new Simulator(m);
  s.tick(40);
  s.event('E');
  assert.equal(s.state, 'A');
  assert.equal(s.enteredAt, 0);
  assert.equal(s.vars.get('v'), true);
});

test('ties between timeouts go to file order', () => {
  const m = mk({ transitions: [tr('A', { after_ms: 10, to: 'B' }), tr('A', { after_ms: 10, to: 'A' })] });
  const s = new Simulator(m);
  s.tick(10);
  assert.equal(s.state, 'B');
  assert.equal(s.trace[1].id, 'T1');
});

test('an earlier deadline wins over file order', () => {
  const m = mk({ transitions: [tr('A', { after_ms: 20, to: 'A' }), tr('A', { after_ms: 5, to: 'B' })] });
  const s = new Simulator(m);
  s.tick(30);
  assert.equal(s.trace[1].id, 'T2');
  assert.equal(s.t, 30);
});

test('a guard is read at check time', () => {
  const m = mk({ transitions: [tr('A', { after_ms: 10, guard: 'v', to: 'B' })] });
  const s = new Simulator(m);
  s.tick(50);
  assert.equal(s.state, 'A');
  s.setVar('v', true);
  s.tick(1);
  assert.equal(s.state, 'B');
  assert.equal(s.trace[1].t, 10);
});

test('SIM001 fires for a wrong expect and passes counts', () => {
  const { r } = run(mk(), 'expect A\nexpect B\n');
  assert.deepEqual([r.passed, r.total], [1, 2]);
  assert.equal(r.findings[0].id, 'SIM001');
  assert.equal(r.findings[0].message, 'line 2: expect B, actual A');
});

test('SIM002 is info, and an error in strict mode', () => {
  assert.equal(run(mk(), 'event E').r.findings[0].severity, 'info');
  assert.equal(run(mk(), 'event E', true).r.findings[0].severity, 'error');
  assert.equal(run(mk(), 'event E').r.trace[1].kind, 'ignored');
});

test('SIM003 fires for an unknown event, state or variable', () => {
  const { v } = run(mk(), 'event NOPE\nexpect Z\nset q true\nevent E\n');
  assert.deepEqual(v.bad.map((x) => x[1].message),
    ['line 1: unknown event NOPE', 'line 2: unknown state Z', 'line 3: unknown variable q']);
  assert.equal(v.good.length, 1);
});

test('SIM004 fires for a bad line and skips comments and blanks', () => {
  const { p } = run(mk(), '# note\n\ntick -1\nset v maybe\njump 5\ntick 5 # ok\nevent\n');
  assert.deepEqual(p.bad.map((x) => x[0]), [3, 4, 5, 7]);
  assert.equal(p.bad[0][1].message, 'line 3: bad line: tick -1');
  assert.equal(p.cmds.length, 1);
});

test('SIM005 fires when one tick passes the fire cap', () => {
  const m = mk({ transitions: [tr('A', { after_ms: 1 })] });
  const { r } = run(m, 'tick 20000\n');
  assert.equal(r.findings[0].id, 'SIM005');
  assert.equal(r.findings[0].message, 'line 1: more than 10000 transitions fired in one tick');
  assert.equal(r.trace.length, 10001);
  assert.equal(r.end_time, 20000);
});

test('SIM005 does not fire at exactly the cap', () => {
  const m = mk({ transitions: [tr('A', { after_ms: 1, to: 'A' })] });
  const ok = run(m, 'tick 10000\n').r;
  assert.equal(ok.findings.length, 0);
  assert.equal(ok.trace.length, 10001);
  assert.equal(run(m, 'tick 10001\n').r.findings[0].id, 'SIM005');
});

test('coverage lists never visited states and never fired ids', () => {
  const m = mk({ states: ['A', 'B', 'C'], transitions: [tr('A', { event: 'E', to: 'B' }), tr('B', { event: 'E', to: 'C' })] });
  const { r } = run(m, 'event E\n');
  assert.deepEqual(r.coverage.never_visited, ['C']);
  assert.deepEqual(r.coverage.never_fired, ['T2']);
  assert.equal(r.coverage.states_pct, '66.7');
  assert.equal(r.coverage.transitions_pct, '50.0');
});

test('trace lines use the column layout of the original', () => {
  assert.equal(traceLine({ t: 5, kind: 'initial', to: 'A' }), 't=     5  A  (initial)');
  assert.equal(traceLine({ t: 5, kind: 'ignored', from: 'A', why: 'E' }), 't=     5  A  (ignored)  E');
  assert.equal(traceLine({ t: 5, kind: 'internal', from: 'A', id: 'T1', why: 'E' }), 't=     5  A (internal)        T1  E');
});

test('number format: ties round to even like Python, empty counts as 100.0', () => {
  assert.equal(fmt1(6.25), '6.2');
  assert.equal(fmt1(6.75), '6.8');
  assert.equal(fmt1(83.33333), '83.3');
  assert.equal(pct(1, 16), '6.2');
  assert.equal(pct(0, 0), '100.0');
});

test('splitLines matches Python splitlines', () => {
  assert.deepEqual(splitLines('a\nb\r\nc\n'), ['a', 'b', 'c']);
  assert.deepEqual(splitLines('a\n\n'), ['a', '']);
  assert.deepEqual(splitLines(''), []);
  assert.deepEqual(splitLines('a\rb'), ['a', 'b']);
});
