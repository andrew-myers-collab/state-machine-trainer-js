'use strict';
// Static checks (SMT rules). The reachability graph ignores guards.
const { parseAction, parseGuard, validAfter, stateNames, reachableStates } = require('./model');
const { pyRepr } = require('./pyfmt');

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set([
  'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double',
  'else', 'enum', 'extern', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long',
  'register', 'restrict', 'return', 'short', 'signed', 'sizeof', 'static', 'struct',
  'switch', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', '_Bool',
  '_Complex', '_Imaginary', 'bool', 'true', 'false', 'setup', 'loop', 'millis', 'Serial',
]);

const finding = (id, severity, message) => ({ id, severity, message });

function findingLine(f) {
  return `${f.id} ${f.severity.padEnd(7)}  ${f.message}`;
}

function count(findings) {
  const out = { errors: 0, warnings: 0, info: 0 };
  const key = { error: 'errors', warning: 'warnings', info: 'info' };
  for (const f of findings) out[key[f.severity]] += 1;
  return out;
}

function summaryLine(findings) {
  const c = count(findings);
  return `errors ${c.errors}  warnings ${c.warnings}  info ${c.info}`;
}

// A string key for the trigger, or null when the trigger is not valid.
function triggerKey(t) {
  const hasEvent = t.event !== null;
  const hasAfter = t.afterMs !== null;
  if (hasEvent === hasAfter) return null;
  if (hasEvent) return JSON.stringify(['event', t.event]);
  return validAfter(t.afterMs) ? JSON.stringify(['after', t.afterMs]) : null;
}

// Values that occur more than once, in order of their second occurrence.
function duplicates(items) {
  const seen = new Set();
  const out = [];
  for (const x of items) {
    if (seen.has(x) && !out.includes(x)) out.push(x);
    seen.add(x);
  }
  return out;
}

function sameGuard(a, b) {
  if (a === null || b === null) return a === b;
  return a[0] === b[0] && a[1] === b[1];
}

function checkMachine(m) {
  const f = [];
  const add = (id, sev, msg) => f.push(finding(id, sev, msg));
  const names = new Set(stateNames(m));
  const events = new Set(m.events);
  const varNames = m.variables;

  // SMT001
  if (m.initial === null) add('SMT001', 'error', 'initial state is missing');
  else if (!names.has(m.initial)) add('SMT001', 'error', `initial state ${m.initial} is not a state`);

  // SMT005
  for (const n of duplicates(stateNames(m))) add('SMT005', 'error', `duplicate state ${n}`);
  for (const n of duplicates(m.events)) add('SMT005', 'error', `duplicate event ${n}`);
  for (const n of [...new Set(m.varDups)].sort()) add('SMT005', 'error', `duplicate variable ${n}`);
  for (const n of duplicates(m.transitions.map((t) => t.id))) {
    add('SMT005', 'error', `duplicate transition id ${n}`);
  }

  // SMT002, SMT003, SMT004, SMT015 per transition
  for (const t of m.transitions) {
    if (!names.has(t.src)) add('SMT002', 'error', `transition ${t.id}: from ${t.src} is not a state`);
    if (t.to !== null && !names.has(t.to)) add('SMT002', 'error', `transition ${t.id}: to ${t.to} is not a state`);
    if (t.event !== null && !events.has(t.event)) {
      add('SMT003', 'error', `transition ${t.id}: event ${t.event} is not declared`);
    }
    const g = parseGuard(t.guard);
    if (g && !varNames.has(g[1])) {
      add('SMT004', 'error', `transition ${t.id}: guard variable ${g[1]} is not declared`);
    }
    for (const a of t.actions) {
      const [kind, v] = parseAction(a);
      if (kind !== 'stub' && !varNames.has(v)) {
        add('SMT004', 'error', `transition ${t.id}: action ${a} names an undeclared variable`);
      }
    }
    if ((t.event !== null) === (t.afterMs !== null)) {
      add('SMT015', 'error', `transition ${t.id}: needs exactly one of event and after_ms`);
    } else if (t.afterMs !== null && !validAfter(t.afterMs)) {
      add('SMT015', 'error', `transition ${t.id}: after_ms must be an integer above 0`);
    }
  }
  for (const s of m.states) {
    for (const a of [...s.entry, ...s.exit]) {
      const [kind, v] = parseAction(a);
      if (kind !== 'stub' && !varNames.has(v)) {
        add('SMT004', 'error', `state ${s.name}: action ${a} names an undeclared variable`);
      }
    }
  }

  // SMT006, SMT007: same source and trigger
  const groups = new Map();
  for (const t of m.transitions) {
    const trig = triggerKey(t);
    if (trig === null) continue;
    const key = JSON.stringify([t.src, trig]);
    if (!groups.has(key)) groups.set(key, { src: t.src, list: [] });
    groups.get(key).list.push(t);
  }
  for (const { src, list } of groups.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const ga = parseGuard(a.guard);
        const gb = parseGuard(b.guard);
        if (sameGuard(ga, gb)) {
          add('SMT006', 'error', `transitions ${a.id} and ${b.id}: same trigger and same guard from ${src}`);
        } else if (!(ga && gb && ga[1] === gb[1] && ga[0] !== gb[0])) {
          add('SMT007', 'warning', `transitions ${a.id} and ${b.id}: same trigger from ${src}, guards can overlap`);
        }
      }
    }
  }

  // SMT010
  if (names.has(m.initial)) {
    const reach = reachableStates(m);
    for (const s of m.states) {
      if (!reach.has(s.name)) add('SMT010', 'warning', `state ${s.name}: no path from initial state ${m.initial}`);
    }
  }

  // SMT011, SMT012
  for (const s of m.states) {
    const outgoing = m.transitions.filter((t) => t.src === s.name);
    if (s.final && outgoing.length) add('SMT012', 'warning', `state ${s.name}: final state has outgoing transitions`);
    if (!s.final && !outgoing.some((t) => t.to !== null)) {
      add('SMT011', 'warning', `state ${s.name}: no outgoing external transition`);
    }
  }

  // SMT013
  const usedEvents = new Set(m.transitions.map((t) => t.event));
  const usedVars = new Set();
  for (const t of m.transitions) {
    const g = parseGuard(t.guard);
    if (g) usedVars.add(g[1]);
    for (const a of t.actions) usedVars.add(parseAction(a)[1]);
  }
  for (const s of m.states) {
    for (const a of [...s.entry, ...s.exit]) usedVars.add(parseAction(a)[1]);
  }
  for (const e of m.events) {
    if (!usedEvents.has(e)) add('SMT013', 'warning', `event ${e} is declared but no transition uses it`);
  }
  for (const v of m.variables.keys()) {
    if (!usedVars.has(v)) add('SMT013', 'warning', `variable ${v} is declared but nothing uses it`);
  }

  // SMT014: only when a final state exists
  const finals = m.states.filter((s) => s.final).map((s) => s.name);
  if (finals.length) {
    const can = new Set(finals);
    const queue = [...finals];
    while (queue.length) {
      const cur = queue.shift();
      for (const t of m.transitions) {
        if (t.to === cur && !can.has(t.src)) {
          can.add(t.src);
          queue.push(t.src);
        }
      }
    }
    for (const s of m.states) {
      if (!can.has(s.name)) add('SMT014', 'info', `state ${s.name}: no final state can be reached`);
    }
  }

  // SMT016
  const stubs = (actions) => actions.filter((a) => parseAction(a)[0] === 'stub').map((a) => ['action', a]);
  const named = [['machine', m.name]];
  named.push(...m.states.map((s) => ['state', s.name]));
  named.push(...m.events.map((e) => ['event', e]));
  named.push(...[...m.variables.keys()].map((v) => ['variable', v]));
  named.push(...m.transitions.map((t) => ['transition', t.id]));
  for (const s of m.states) named.push(...stubs([...s.entry, ...s.exit]));
  for (const t of m.transitions) named.push(...stubs(t.actions));
  const seen = new Set();
  for (const [kind, name] of named) {
    const key = JSON.stringify([kind, name]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!NAME_RE.test(name)) add('SMT016', 'error', `${kind} name ${pyRepr(name)} does not match the identifier pattern`);
    else if (RESERVED.has(name)) add('SMT016', 'error', `${kind} name ${name} is a reserved word`);
  }

  // Array.sort is stable: findings keep their discovery order inside one rule.
  return f.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function hasError(findings, strict = false) {
  return findings.some((x) => x.severity === 'error' || (strict && x.severity === 'warning'));
}

module.exports = { checkMachine, hasError, count, summaryLine, findingLine, finding };
