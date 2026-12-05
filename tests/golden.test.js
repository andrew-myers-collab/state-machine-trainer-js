'use strict';
// One test per golden case. The expected files come from the Python original.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ROOT } = require('./helpers');

const GOLD = path.join(ROOT, 'golden');
const cases = JSON.parse(fs.readFileSync(path.join(GOLD, 'cases.json'), 'utf8'));
const read = (name) => {
  const f = path.join(GOLD, 'expected', name);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : '';
};

test('golden: the list has at least three cases', () => {
  assert.ok(cases.length >= 3);
});

for (const c of cases) {
  test(`golden: ${c.name}`, () => {
    const p = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.js'), ...c.args], {
      cwd: GOLD, encoding: 'utf8',
    });
    assert.equal(p.stdout.replace(/\r\n/g, '\n'), read(c.name + '.out'));
    assert.equal(p.stderr.replace(/\r\n/g, '\n'), read(c.name + '.err'));
    assert.equal(p.status, c.exit);
  });
}
