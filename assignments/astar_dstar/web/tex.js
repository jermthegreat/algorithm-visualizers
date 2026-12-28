/* tex(): the small piece of LaTeX this page's formulas use, as MathML, which
   browsers typeset natively -- no library, no network, and the page still
   opens from file://. The same converter as sort_race/web/math.js. */

(function () {
'use strict';

var SYM = {
  cdot: '⋅', times: '×', le: '≤', ge: '≥', approx: '≈', ldots: '…', cdots: '⋯',
  lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', to: '→', infty: '∞',
  sum: '∑', mid: '|', ne: '≠', Rightarrow: '⇒', gets: '←', lt: '<', gt: '>', emptyset: '∅', in: '∈', cup: '∪', Delta: 'Δ', coloneq: '≔'
};
var FENCE = { lceil: 1, rceil: 1, lfloor: 1, rfloor: 1 };
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function tex(src, display) {
  var p = { s: src, i: 0 };
  var body = seq(p, null);
  return '<math' + (display ? ' display="block"' : '') + '><mrow>' + body + '</mrow></math>';
}

function seq(p, end) {
  var out = '';
  while (p.i < p.s.length) {
    if (end && p.s[p.i] === end) { p.i++; break; }
    var a = atom(p);
    if (a === null) continue;
    out += scripts(p, a);
  }
  return out;
}

function group(p) {
  while (p.s[p.i] === ' ') p.i++;
  if (p.s[p.i] === '{') { p.i++; return '<mrow>' + seq(p, '}') + '</mrow>'; }
  var a = atom(p);
  return a === null ? '<mrow></mrow>' : a.html;
}

function scripts(p, a) {
  var sub = null, sup = null;
  for (var k = 0; k < 2; k++) {
    if (p.s[p.i] === '_') { p.i++; sub = group(p); }
    else if (p.s[p.i] === '^') { p.i++; sup = group(p); }
  }
  if (sub === null && sup === null) return a.html;
  if (a.big) {
    if (sub !== null && sup !== null) return '<munderover>' + a.html + sub + sup + '</munderover>';
    return sub !== null ? '<munder>' + a.html + sub + '</munder>' : '<mover>' + a.html + sup + '</mover>';
  }
  if (sub !== null && sup !== null) return '<msubsup>' + a.html + sub + sup + '</msubsup>';
  return sub !== null ? '<msub>' + a.html + sub + '</msub>' : '<msup>' + a.html + sup + '</msup>';
}

function readGroupRaw(p) {
  while (p.s[p.i] === ' ') p.i++;
  if (p.s[p.i] !== '{') return '';
  var depth = 0, start = ++p.i;
  for (; p.i < p.s.length; p.i++) {
    if (p.s[p.i] === '{') depth++;
    else if (p.s[p.i] === '}') { if (!depth) break; depth--; }
  }
  return p.s.slice(start, p.i++);
}

function atom(p) {
  var c = p.s[p.i];
  if (c === ' ') { p.i++; return null; }
  if (c === '{') { p.i++; return { html: '<mrow>' + seq(p, '}') + '</mrow>' }; }
  if (c === '\\') {
    p.i++;
    var m = /^[A-Za-z]+/.exec(p.s.slice(p.i));
    if (!m) {
      var ch = p.s[p.i++], gap = { ',': '0.17em', ':': '0.22em', ';': '0.28em', ' ': '0.3em' }[ch];
      return gap ? { html: '<mspace width="' + gap + '"/>' } : { html: '<mo>' + esc(ch) + '</mo>' };
    }
    var cmd = m[0];
    p.i += cmd.length;
    if (cmd === 'frac' || cmd === 'tfrac' || cmd === 'dfrac') {
      var num = group(p), den = group(p);
      return { html: '<mfrac' + (cmd === 'tfrac' ? ' displaystyle="false"' : '') + '>' + num + den + '</mfrac>' };
    }
    if (cmd === 'text') return { html: '<mtext>' + esc(readGroupRaw(p)) + '</mtext>' };
    if (cmd === 'mathrm') return { html: '<mi mathvariant="normal">' + esc(readGroupRaw(p)) + '</mi>' };
    if (cmd === 'log') return { html: '<mi>log</mi>' };
    if (cmd === 'quad') return { html: '<mspace width="1em"/>' };
    if (cmd === 'qquad') return { html: '<mspace width="2em"/>' };
    if (cmd === 'left' || cmd === 'right') {
      if (p.s[p.i] === '\\') return atom(p);     // \left\lfloor and friends
      var d = p.s[p.i++];
      return d === '.' ? null : { html: '<mo stretchy="true">' + esc(d) + '</mo>' };
    }
    if (cmd === 'sum') return { html: '<mo largeop="true" movablelimits="false">' + SYM.sum + '</mo>', big: true };
    if (SYM[cmd]) return { html: '<mo' + (FENCE[cmd] ? ' stretchy="false"' : '') + '>' + SYM[cmd] + '</mo>' };
    return { html: '<mi>' + esc(cmd) + '</mi>' };
  }
  if (/[0-9.]/.test(c)) {
    var num2 = /^[0-9]*\.?[0-9]+/.exec(p.s.slice(p.i))[0];
    p.i += num2.length;
    return { html: '<mn>' + num2 + '</mn>' };
  }
  if (/[A-Za-z]/.test(c)) { p.i++; return { html: '<mi>' + c + '</mi>' }; }
  p.i++;
  if (c === '-') c = '−';
  // plain brackets keep their size; only \left / \right stretch
  if ('()[]|'.indexOf(c) >= 0) return { html: '<mo stretchy="false">' + esc(c) + '</mo>' };
  return { html: '<mo>' + esc(c) + '</mo>' };
}


window.Tex = { tex: tex };
})();
