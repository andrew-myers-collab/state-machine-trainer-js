'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { toMermaid } = require('../src/mermaid');
const { toArduino } = require('../src/arduino');
const { loadMachine } = require('../src/loader');
const { mk, tr, sample } = require('./helpers');

const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

test('mermaid: the sample matches the committed expected file', () => {
  assert.equal(toMermaid(loadMachine(sample('crossing.json'))), read(sample('expected', 'crossing.mmd')));
});

test('arduino: the sample matches the committed expected file', () => {
  assert.equal(toArduino(loadMachine(sample('crossing.json'))), read(sample('expected', 'crossing.ino')));
});

test('mermaid: label has event, guard and actions', () => {
  const m = mk({ transitions: [tr('A', { event: 'E', guard: '!v', to: 'B', actions: ['set:v', 'beep'] })] });
  assert.match(toMermaid(m), /A --> B : E \[!v\] \/ set:v, beep\n/);
});

test('mermaid: internal transitions become notes and finals end the diagram', () => {
  const m = mk({ finals: ['B'], transitions: [tr('A', { id: 'N1', event: 'E' })] });
  const text = toMermaid(m);
  assert.match(text, /note right of A\n {8}N1: E\n {4}end note\n/);
  assert.match(text, / {4}B --> \[\*\]\n/);
});

test('mermaid: --mark-unreachable adds a class line only when needed', () => {
  const m = mk({ states: ['A', 'B', 'C'], transitions: [tr('A', { event: 'E', to: 'B' })] });
  assert.match(toMermaid(m, true), /class C unreachable\n$/);
  assert.ok(!toMermaid(m, false).includes('classDef'));
});

test('arduino: the serial part can be left out', () => {
  const m = loadMachine(sample('crossing.json'));
  assert.ok(toArduino(m, true).includes('Serial.begin(9600);'));
  assert.ok(!toArduino(m, false).includes('Serial'));
});

test('arduino: guards make an if chain and the delay uses the wrap-safe form', () => {
  const text = toArduino(loadMachine(sample('crossing.json')));
  assert.ok(text.includes('if (!var_ped_waiting && (unsigned long)(millis() - entered_at) >= 4000UL) {'));
  assert.ok(text.includes('} else if (var_ped_waiting && (unsigned long)(millis() - entered_at) >= 4000UL) {'));
});

test('output is stable: the same input gives the same text', () => {
  const m = loadMachine(sample('crossing.json'));
  assert.equal(toArduino(m), toArduino(m));
  assert.equal(toMermaid(m), toMermaid(m));
});
