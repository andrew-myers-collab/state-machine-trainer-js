'use strict';
// Load a machine JSON file. The machine loads even when it has semantic errors.
const fs = require('node:fs');

class LoadError extends Error {}

// A JSON object that keeps key order and remembers duplicate keys.
class Obj {
  constructor() {
    this.map = new Map();
    this.dups = [];
  }
  get(key, dflt = undefined) {
    return this.map.has(key) ? this.map.get(key) : dflt;
  }
}

// A JSON number written with a dot or an exponent. Python reads it as a float, not an integer.
class Float {
  constructor(value) {
    this.value = value;
  }
}

// Parse text that JSON.parse already accepted. Keeps duplicate keys and float literals.
function parseJson(text) {
  let i = 0;
  const ws = () => {
    while (' \t\n\r'.includes(text[i])) i++;
  };
  const str = () => {
    let j = i + 1;
    while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
    const s = JSON.parse(text.slice(i, j + 1));
    i = j + 1;
    return s;
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      const o = new Obj();
      ws();
      if (text[i] === '}') {
        i++;
        return o;
      }
      for (;;) {
        ws();
        const k = str();
        ws();
        i++; // the colon
        const v = value();
        if (o.map.has(k)) o.dups.push(k);
        o.map.set(k, v);
        ws();
        if (text[i++] === ',') continue;
        return o;
      }
    }
    if (c === '[') {
      i++;
      const a = [];
      ws();
      if (text[i] === ']') {
        i++;
        return a;
      }
      for (;;) {
        a.push(value());
        ws();
        if (text[i++] === ',') continue;
        return a;
      }
    }
    if (c === '"') return str();
    for (const [word, v] of [['true', true], ['false', false], ['null', null]]) {
      if (text.startsWith(word, i)) {
        i += word.length;
        return v;
      }
    }
    const m = /-?\d+(\.\d+)?([eE][+-]?\d+)?/y;
    m.lastIndex = i;
    const hit = m.exec(text);
    i = m.lastIndex;
    const n = Number(hit[0]);
    return hit[1] || hit[2] ? new Float(n) : n;
  };
  return value();
}

function need(obj, key, where) {
  if (!obj.map.has(key)) throw new LoadError(`${where}: missing key '${key}'`);
  return obj.get(key);
}

function strList(v, where) {
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) {
    throw new LoadError(`${where}: must be a list of strings`);
  }
  return [...v];
}

// Return a string value, or null when the key is absent or null.
function optStr(obj, key, where) {
  const v = obj.get(key, null);
  if (v !== null && typeof v !== 'string') throw new LoadError(`${where}: '${key}' must be a string`);
  return v;
}

function parseMachine(doc) {
  if (!(doc instanceof Obj)) throw new LoadError('machine file must hold a JSON object');
  const name = need(doc, 'name', 'machine');
  if (typeof name !== 'string') throw new LoadError("machine: 'name' must be a string");
  const initial = optStr(doc, 'initial', 'machine');
  const rawVars = doc.get('vars', new Obj());
  if (!(rawVars instanceof Obj)) throw new LoadError("machine: 'vars' must be an object");
  for (const [key, val] of rawVars.map) {
    if (typeof val !== 'boolean') throw new LoadError(`vars: '${key}' must be true or false`);
  }
  const events = strList(doc.get('events', []), 'events');

  const rawStates = need(doc, 'states', 'machine');
  if (!Array.isArray(rawStates)) throw new LoadError("machine: 'states' must be a list");
  const states = rawStates.map((rs, idx) => {
    const where = `states[${idx + 1}]`;
    if (!(rs instanceof Obj)) throw new LoadError(`${where}: must be an object`);
    const sname = need(rs, 'name', where);
    if (typeof sname !== 'string') throw new LoadError(`${where}: 'name' must be a string`);
    const final = rs.get('final', false);
    if (typeof final !== 'boolean') throw new LoadError(`${where}: 'final' must be true or false`);
    return {
      name: sname,
      entry: strList(rs.get('entry', []), where + '.entry'),
      exit: strList(rs.get('exit', []), where + '.exit'),
      final,
    };
  });

  const rawTrs = doc.get('transitions', []);
  if (!Array.isArray(rawTrs)) throw new LoadError("machine: 'transitions' must be a list");
  const transitions = rawTrs.map((rt, idx) => {
    const where = `transitions[${idx + 1}]`;
    if (!(rt instanceof Obj)) throw new LoadError(`${where}: must be an object`);
    const src = need(rt, 'from', where);
    const id = rt.get('id', `T${idx + 1}`);
    for (const [label, val] of [['from', src], ['id', id]]) {
      if (typeof val !== 'string') throw new LoadError(`${where}: '${label}' must be a string`);
    }
    const event = optStr(rt, 'event', where);
    const guard = optStr(rt, 'guard', where);
    const to = optStr(rt, 'to', where);
    return {
      id,
      src,
      event,
      afterMs: rt.get('after_ms', null), // kept raw so checks can report a bad value
      guard,
      to,
      actions: strList(rt.get('actions', []), where + '.actions'),
    };
  });
  return {
    name,
    initial,
    variables: new Map(rawVars.map),
    events,
    states,
    transitions,
    varDups: [...rawVars.dups],
  };
}

const ERRNO_TEXT = {
  ENOENT: 'No such file or directory',
  EACCES: 'Permission denied',
  EISDIR: 'Is a directory',
  EPERM: 'Permission denied',
};

function readText(path) {
  try {
    return fs.readFileSync(path, 'utf8');
  } catch (err) {
    throw new LoadError(`cannot read ${path}: ${ERRNO_TEXT[err.code] || err.code || err.message}`);
  }
}

function loadMachine(path) {
  const text = readText(path);
  try {
    JSON.parse(text);
  } catch (err) {
    throw new LoadError(`${path}: bad JSON: ${err.message}`);
  }
  return parseMachine(parseJson(text));
}

module.exports = { LoadError, Obj, Float, parseMachine, parseJson, loadMachine, readText };
