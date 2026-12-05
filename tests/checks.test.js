'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkMachine, hasError } = require('../src/checks');
const { mk, tr, ids } = require('./helpers');

const has = (m, id) => ids(checkMachine(m)).includes(id);

test('SMT001 fires for a missing or unknown initial state', () => {
  assert.ok(has(mk({ initial: 'Z' }), 'SMT001'));
  assert.ok(has(mk({ initial: null }), 'SMT001'));
  assert.ok(!has(mk(), 'SMT001'));
});

test('SMT002 fires for an unknown from or to state', () => {
  assert.ok(has(mk({ transitions: [tr('A', { event: 'E', to: 'Z' })] }), 'SMT002'));
  assert.ok(has(mk({ transitions: [tr('Z', { event: 'E', to: 'A' })] }), 'SMT002'));
  assert.ok(!has(mk({ transitions: [tr('A', { event: 'E', to: 'B' })] }), 'SMT002'));
});

test('SMT003 fires for an undeclared event', () => {
  assert.ok(has(mk({ transitions: [tr('A', { event: 'X', to: 'B' })] }), 'SMT003'));
  assert.ok(!has(mk({ transitions: [tr('A', { event: 'E', to: 'B' })] }), 'SMT003'));
});

test('SMT004 fires for an undeclared guard or action variable', () => {
  assert.ok(has(mk({ transitions: [tr('A', { event: 'E', guard: 'q', to: 'B' })] }), 'SMT004'));
  assert.ok(has(mk({ transitions: [tr('A', { event: 'E', actions: ['set:q'] })] }), 'SMT004'));
  assert.ok(has(mk({ statesRaw: [{ name: 'A', entry: ['clear:q'] }] }), 'SMT004'));
  assert.ok(!has(mk({ transitions: [tr('A', { event: 'E', guard: '!v', actions: ['set:v'] })] }), 'SMT004'));
});

test('SMT005 fires for duplicate names and ids', () => {
  assert.ok(has(mk({ states: ['A', 'A'] }), 'SMT005'));
  assert.ok(has(mk({ events: ['E', 'E'] }), 'SMT005'));
  assert.ok(has(mk({ transitions: [tr('A', { id: 'T', event: 'E' }), tr('B', { id: 'T', event: 'E' })] }), 'SMT005'));
  assert.ok(!has(mk(), 'SMT005'));
});

test('SMT006 fires for the same trigger and the same guard', () => {
  const two = [tr('A', { event: 'E', to: 'B' }), tr('A', { event: 'E', to: 'A' })];
  assert.ok(has(mk({ transitions: two }), 'SMT006'));
  const guarded = [tr('A', { event: 'E', guard: 'v' }), tr('A', { event: 'E', guard: ' v ' })];
  assert.ok(has(mk({ transitions: guarded }), 'SMT006'));
  const other = [tr('A', { event: 'E' }), tr('B', { event: 'E' })];
  assert.ok(!has(mk({ transitions: other }), 'SMT006'));
});

test('SMT007 fires for guards that can overlap, not for X and !X', () => {
  const excl = [tr('A', { event: 'E', guard: 'v' }), tr('A', { event: 'E', guard: '!v' })];
  assert.ok(!has(mk({ transitions: excl }), 'SMT007'));
  const mixed = [tr('A', { event: 'E', guard: 'v' }), tr('A', { event: 'E' })];
  assert.ok(has(mk({ transitions: mixed }), 'SMT007'));
  assert.ok(!has(mk({ transitions: mixed }), 'SMT006'));
});

test('SMT010 fires for a state with no path from the initial state', () => {
  const m = mk({ states: ['A', 'B', 'C'], transitions: [tr('A', { event: 'E', to: 'B' })] });
  const f = checkMachine(m).filter((x) => x.id === 'SMT010');
  assert.deepEqual(f.map((x) => x.message), ['state C: no path from initial state A']);
});

test('SMT011 and SMT012 follow final and external transitions', () => {
  const m = mk({ finals: ['B'], transitions: [tr('B', { event: 'E', to: 'A' })] });
  assert.ok(has(m, 'SMT012'));
  assert.ok(has(m, 'SMT011')); // A has no outgoing external transition
  const ok = mk({ finals: ['B'], transitions: [tr('A', { event: 'E', to: 'B' })] });
  assert.ok(!has(ok, 'SMT011') && !has(ok, 'SMT012'));
});

test('SMT013 fires for an unused event or variable', () => {
  const f = checkMachine(mk());
  assert.deepEqual(f.filter((x) => x.id === 'SMT013').map((x) => x.message),
    ['event E is declared but no transition uses it', 'variable v is declared but nothing uses it']);
  const used = mk({ transitions: [tr('A', { event: 'E', guard: 'v', to: 'B' })] });
  assert.ok(!has(used, 'SMT013'));
});

test('SMT014 fires only when a final state exists', () => {
  assert.ok(!has(mk(), 'SMT014'));
  const m = mk({ states: ['A', 'B', 'C'], finals: ['C'], transitions: [tr('A', { event: 'E', to: 'B' })] });
  assert.deepEqual(checkMachine(m).filter((x) => x.id === 'SMT014').map((x) => x.severity), ['info', 'info', 'info'].slice(0, 2));
});

test('SMT015 fires for a missing, double or bad trigger', () => {
  assert.ok(has(mk({ transitions: [tr('A', {})] }), 'SMT015'));
  assert.ok(has(mk({ transitions: [tr('A', { event: 'E', after_ms: 5 })] }), 'SMT015'));
  assert.ok(has(mk({ transitions: [tr('A', { after_ms: 0 })] }), 'SMT015'));
  assert.ok(has(mk({ transitions: [tr('A', { after_ms: '5' })] }), 'SMT015'));
  assert.ok(has(mk({ transitions: [tr('A', { after_ms: true })] }), 'SMT015'));
  assert.ok(!has(mk({ transitions: [tr('A', { after_ms: 5, to: 'B' })] }), 'SMT015'));
});

test('SMT016 fires for a bad pattern or a reserved word, once per name', () => {
  assert.ok(has(mk({ states: ['A', '2x'] }), 'SMT016'));
  assert.ok(has(mk({ states: ['A', 'int'] }), 'SMT016'));
  assert.ok(has(mk({ states: ['A', 'loop'] }), 'SMT016'));
  const twice = mk({ statesRaw: [{ name: 'A', entry: ['do-it'], exit: ['do-it'] }] });
  assert.equal(checkMachine(twice).filter((x) => x.id === 'SMT016').length, 1);
  assert.ok(!has(mk(), 'SMT016'));
});

test('findings keep rule order and discovery order inside a rule', () => {
  const m = mk({ states: ['A', 'B'], transitions: [tr('A', { event: 'X', to: 'Q' }), tr('B', { event: 'Y', to: 'Q' })] });
  const f = checkMachine(m);
  const order = ids(f);
  assert.deepEqual(order, [...order].sort());
  const two = f.filter((x) => x.id === 'SMT002').map((x) => x.message);
  assert.ok(two[0].startsWith('transition T1') && two[1].startsWith('transition T2'));
});

test('hasError counts warnings only in strict mode', () => {
  const warn = [{ id: 'SMT011', severity: 'warning', message: 'x' }];
  assert.equal(hasError(warn), false);
  assert.equal(hasError(warn, true), true);
  assert.equal(hasError([{ id: 'SMT001', severity: 'error', message: 'x' }]), true);
});
