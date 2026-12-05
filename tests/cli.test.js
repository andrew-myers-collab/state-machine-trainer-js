'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseJson, parseMachine, loadMachine } = require('../src/loader');
const { runCli, sample, ROOT } = require('./helpers');

const CROSSING = sample('crossing.json');
const SCRIPT = sample('crossing.script');
const BAD = sample('defects', 'bad_machine.json');

function tmpFile(name, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smt-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
}

test('exit 0 on the clean sample for check and simulate', () => {
  assert.equal(runCli('check', CROSSING).out, 'errors 0  warnings 0  info 0\n');
  const sim = runCli('simulate', CROSSING, SCRIPT);
  assert.equal(sim.code, 0);
  assert.ok(sim.out.includes('expect: 8/8 pass'));
});

test('exit 1 on the defect sample, 0 for warnings unless --strict', () => {
  assert.equal(runCli('check', BAD).code, 1);
  const warnOnly = tmpFile('w.json', '{"name":"w","initial":"A","states":[{"name":"A"}]}');
  assert.equal(runCli('check', warnOnly).code, 0);
  assert.equal(runCli('check', warnOnly, '--strict').code, 1);
});

test('exit 2: missing machine file, missing script file, empty file, bad JSON', () => {
  assert.equal(runCli('check', path.join(ROOT, 'nope.json')).code, 2);
  assert.equal(runCli('simulate', CROSSING, path.join(ROOT, 'nope.script')).code, 2);
  assert.equal(runCli('check', tmpFile('e.json', '')).code, 2);
  const r = runCli('check', tmpFile('b.json', '{"name": '));
  assert.equal(r.code, 2);
  assert.match(r.err, /^error: .*bad JSON/);
});

test('exit 2: wrong shape and wrong value types', () => {
  assert.equal(runCli('check', tmpFile('a.json', '[1]')).code, 2);
  assert.equal(runCli('check', tmpFile('n.json', '{"states":[]}')).code, 2);
  assert.equal(runCli('check', tmpFile('t.json', '{"name":"m","states":[{"name":"A","final":"y"}]}')).code, 2);
  assert.equal(runCli('check', tmpFile('v.json', '{"name":"m","vars":{"x":1},"states":[]}')).code, 2);
});

test('exit 2: usage errors', () => {
  assert.equal(runCli().code, 2);
  assert.equal(runCli('frobnicate').code, 2);
  assert.equal(runCli('check').code, 2);
  assert.equal(runCli('check', CROSSING, '--format', 'xml').code, 2);
  assert.equal(runCli('check', CROSSING, '--nope').code, 2);
  assert.equal(runCli('check', CROSSING, 'extra').code, 2);
  assert.equal(runCli('simulate', CROSSING).code, 2);
  assert.equal(runCli('simulate', CROSSING, SCRIPT, '--min-coverage', 'high').code, 2);
  assert.equal(runCli('simulate', CROSSING, SCRIPT, '--min-coverage').code, 2);
});

test('options: abbreviations, =value form and negative numbers work', () => {
  assert.equal(runCli('check', CROSSING, '--form=json').code, 0);
  assert.equal(runCli('simulate', CROSSING, SCRIPT, '--min-coverage=50').code, 0);
  assert.equal(runCli('simulate', CROSSING, SCRIPT, '--min-coverage', '-5').code, 0);
});

test('--min-coverage exits 1 and names the low metric', () => {
  const r = runCli('simulate', CROSSING, SCRIPT, '--min-coverage', '90');
  assert.equal(r.code, 1);
  assert.ok(r.out.includes('coverage below 90.0%: states 83.3%, transitions 57.1%'));
  assert.equal(runCli('simulate', CROSSING, SCRIPT, '--min-coverage', '50').code, 0);
});

test('json output parses and keeps the key order of the original', () => {
  const data = JSON.parse(runCli('simulate', CROSSING, SCRIPT, '--format', 'json').out);
  assert.deepEqual(Object.keys(data), ['check', 'trace', 'script_findings', 'expect', 'coverage',
    'end_state', 'end_time', 'coverage_below_min', 'ok']);
  assert.equal(data.trace.length, 9);
  assert.equal(data.coverage.transitions_pct, '57.1');
  assert.equal(JSON.parse(runCli('check', BAD, '--format', 'json').out).errors, 4);
});

test('mermaid and arduino print nothing and exit 1 on an error finding', () => {
  for (const cmd of ['mermaid', 'arduino']) {
    const r = runCli(cmd, BAD);
    assert.deepEqual([r.code, r.out], [1, '']);
    assert.ok(r.err.includes('SMT002'));
  }
});

test('--out writes an LF file and creates the folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smt-'));
  const target = path.join(dir, 'sub', 'x.mmd');
  assert.equal(runCli('mermaid', CROSSING, '--out', target).code, 0);
  const bytes = fs.readFileSync(target);
  assert.ok(!bytes.includes(13));
  assert.ok(bytes.length > 100);
});

test('loader: duplicate vars keys and float after_ms are kept', () => {
  const m = parseMachine(parseJson('{"name":"m","vars":{"a":true,"a":false},"states":[{"name":"A"}],' +
    '"transitions":[{"from":"A","after_ms":5.0,"to":"A"}]}'));
  assert.deepEqual(m.varDups, ['a']);
  assert.equal(m.variables.get('a'), false);
  assert.equal(m.transitions[0].id, 'T1');
  assert.ok(typeof m.transitions[0].afterMs === 'object');
});

test('loader: loads a machine that has semantic errors', () => {
  const m = loadMachine(BAD);
  assert.equal(m.states.length, 4);
  assert.equal(m.transitions[3].afterMs, 0);
});

test('demo exits 0 and prints the summary lines', () => {
  const p = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.js'), 'demo'], { encoding: 'utf8' });
  assert.equal(p.status, 0);
  for (const text of ['expect: 8/8 pass', 'states 5/6 83.3%', 'transitions 8/14 57.1%',
    'errors 4  warnings 3  info 0', 'defect sample exit code: 1 (expected 1)']) {
    assert.ok(p.stdout.includes(text), text);
  }
});
