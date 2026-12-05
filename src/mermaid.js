'use strict';
// Mermaid stateDiagram-v2 output.
const { reachableStates } = require('./model');

function label(t) {
  let text = t.event !== null ? t.event : `after ${t.afterMs} ms`;
  if (t.guard) text += ` [${t.guard}]`;
  if (t.actions.length) text += ' / ' + t.actions.join(', ');
  return text;
}

function toMermaid(m, markUnreachable = false) {
  const out = ['stateDiagram-v2', `    [*] --> ${m.initial}`];
  for (const t of m.transitions) {
    if (t.to !== null) out.push(`    ${t.src} --> ${t.to} : ${label(t)}`);
  }
  for (const s of m.states) {
    const internal = m.transitions.filter((t) => t.src === s.name && t.to === null);
    if (!internal.length) continue;
    out.push(`    note right of ${s.name}`);
    for (const t of internal) out.push(`        ${t.id}: ${label(t)}`);
    out.push('    end note');
  }
  for (const s of m.states) {
    if (s.final) out.push(`    ${s.name} --> [*]`);
  }
  if (markUnreachable) {
    const reach = reachableStates(m);
    const lost = m.states.filter((s) => !reach.has(s.name)).map((s) => s.name);
    if (lost.length) {
      out.push('    classDef unreachable stroke-dasharray: 5 5');
      out.push(`    class ${lost.join(', ')} unreachable`);
    }
  }
  return out.join('\n') + '\n';
}

module.exports = { toMermaid };
