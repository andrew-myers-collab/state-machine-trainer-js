'use strict';
// Deterministic simulator with a virtual millisecond clock. No wall-clock time, no randomness.
const { parseAction, parseGuard, getState, stateNames } = require('./model');
const { pct } = require('./pyfmt');

const FIRE_CAP = 10000;

class FireCapError extends Error {}

class Simulator {
  constructor(machine) {
    this.m = machine;
    this.vars = new Map(machine.variables);
    this.t = 0;
    this.state = machine.initial;
    this.enteredAt = 0;
    this.trace = [];
    this.actionsRun = []; // plain actions in the order they ran
    this.visited = new Set([this.state]);
    this.fired = new Set();
    this.byState = new Map();
    for (const tr of machine.transitions) {
      if (!this.byState.has(tr.src)) this.byState.set(tr.src, []);
      this.byState.get(tr.src).push(tr);
    }
    this.runActions(this.stateActions(this.state, 'entry'));
    this.trace.push({ t: 0, kind: 'initial', from: null, to: this.state, id: null, why: '(initial)' });
  }

  outgoing() {
    return this.byState.get(this.state) || [];
  }

  stateActions(name, which) {
    const st = getState(this.m, name);
    return st ? [...st[which]] : [];
  }

  runActions(actions) {
    for (const a of actions) {
      const [kind, name] = parseAction(a);
      if (kind === 'set') this.vars.set(name, true);
      else if (kind === 'clear') this.vars.set(name, false);
      else this.actionsRun.push(name);
    }
  }

  guardOk(tr) {
    const g = parseGuard(tr.guard);
    if (g === null) return true;
    return (this.vars.get(g[1]) || false) !== g[0];
  }

  fire(tr, why) {
    this.fired.add(tr.id);
    const before = this.actionsRun.length;
    if (tr.to === null) {
      this.runActions(tr.actions);
      this.trace.push({
        t: this.t, kind: 'internal', from: this.state, to: this.state,
        id: tr.id, why, actions: this.actionsRun.slice(before),
      });
      return;
    }
    this.runActions(this.stateActions(this.state, 'exit'));
    this.runActions(tr.actions);
    const src = this.state;
    this.state = tr.to;
    this.enteredAt = this.t;
    this.visited.add(this.state);
    this.runActions(this.stateActions(this.state, 'entry'));
    this.trace.push({
      t: this.t, kind: 'fire', from: src, to: tr.to,
      id: tr.id, why, actions: this.actionsRun.slice(before),
    });
  }

  setVar(name, value) {
    this.vars.set(name, value);
  }

  // Send one event. Return false when the event was ignored.
  event(name) {
    for (const tr of this.outgoing()) {
      if (tr.event === name && this.guardOk(tr)) {
        this.fire(tr, name);
        return true;
      }
    }
    this.trace.push({ t: this.t, kind: 'ignored', from: this.state, to: null, id: null, why: name });
    return false;
  }

  // Move the clock by ms. Fire each timeout in deadline order; ties go to file order.
  tick(ms) {
    const target = this.t + ms;
    let fires = 0;
    for (;;) {
      let due = null;
      for (const tr of this.outgoing()) {
        if (tr.afterMs === null || !this.guardOk(tr)) continue;
        const deadline = this.enteredAt + tr.afterMs;
        if (due === null || deadline < due.deadline) due = { deadline, tr };
      }
      if (due === null || due.deadline > target) break;
      fires += 1;
      if (fires > FIRE_CAP) {
        this.t = target;
        throw new FireCapError(`more than ${FIRE_CAP} transitions fired in one tick`);
      }
      this.t = due.deadline;
      this.fire(due.tr, `after ${due.tr.afterMs} ms`);
    }
    this.t = target;
  }

  coverage() {
    const names = new Set(stateNames(this.m));
    const ids = this.m.transitions.map((t) => t.id);
    const allIds = new Set(ids);
    const visited = [...this.visited].filter((s) => names.has(s)).length;
    const fired = [...this.fired].filter((i) => allIds.has(i)).length;
    return {
      states_visited: visited,
      states_total: names.size,
      states_pct: pct(visited, names.size),
      transitions_fired: fired,
      transitions_total: allIds.size,
      transitions_pct: pct(fired, allIds.size),
      never_visited: this.m.states.filter((s) => !this.visited.has(s.name)).map((s) => s.name),
      never_fired: ids.filter((i) => !this.fired.has(i)),
    };
  }
}

module.exports = { Simulator, FireCapError, FIRE_CAP };
