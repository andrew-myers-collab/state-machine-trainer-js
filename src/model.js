'use strict';
// Plain data and small parse helpers for a flat state machine.

// Return [negated, variable] for "VAR" or "!VAR". Return null for no guard.
function parseGuard(guard) {
  if (guard === null) return null;
  const g = guard.trim();
  return g.startsWith('!') ? [true, g.slice(1).trim()] : [false, g];
}

// Return [kind, name] where kind is set, clear or stub.
function parseAction(action) {
  if (action.startsWith('set:')) return ['set', action.slice(4)];
  if (action.startsWith('clear:')) return ['clear', action.slice(6)];
  return ['stub', action];
}

function validAfter(v) {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

function stateNames(m) {
  return m.states.map((s) => s.name);
}

function getState(m, name) {
  return m.states.find((s) => s.name === name) || null;
}

// Breadth-first search from the initial state. Guards are ignored.
function reachableStates(m) {
  const names = new Set(stateNames(m));
  if (!names.has(m.initial)) return new Set();
  const seen = new Set([m.initial]);
  const queue = [m.initial];
  while (queue.length) {
    const cur = queue.shift();
    for (const t of m.transitions) {
      if (t.src === cur && names.has(t.to) && !seen.has(t.to)) {
        seen.add(t.to);
        queue.push(t.to);
      }
    }
  }
  return seen;
}

module.exports = { parseGuard, parseAction, validAfter, stateNames, getState, reachableStates };
