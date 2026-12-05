'use strict';
// Small helpers that match the text output of the Python original.

// Format a number with one decimal. Exact ties round to even, as Python does.
function fmt1(x) {
  const s = x * 10;
  const frac = Math.abs(s % 1);
  if (frac === 0.5) {
    const lo = Math.floor(s);
    const n = lo % 2 === 0 ? lo : lo + 1;
    return (n / 10).toFixed(1);
  }
  return x.toFixed(1);
}

// Percent as a string with one decimal. No items counts as 100.0.
function pct(num, den) {
  return den ? fmt1((100.0 * num) / den) : '100.0';
}

// Python repr() of a string (used in the SMT016 message).
function pyRepr(s) {
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = quote;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === quote || ch === '\\') out += '\\' + ch;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c < 0x20 || c === 0x7f) out += '\\x' + c.toString(16).padStart(2, '0');
    else out += ch;
  }
  return out + quote;
}

// JSON text like Python json.dumps(value, indent=2): ASCII only.
function dumps(value) {
  return JSON.stringify(value, null, 2).replace(
    /[\u007f-￿]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')
  );
}

module.exports = { fmt1, pct, pyRepr, dumps };
