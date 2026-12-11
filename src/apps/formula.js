// Spreadsheet formula engine: tokenizer, Pratt-style parser, evaluator with
// cross-sheet references, ranges, criteria functions and lookups, plus
// relative-reference shifting for fill and paste.

export const err = code => ({ err: code });
export const isErr = v => v !== null && typeof v === 'object' && 'err' in v;

export function colToNum(s) {
  let n = 0;
  for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}
export function numToCol(n) {
  let s = '';
  n += 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
export const refName = (r, c) => numToCol(c) + (r + 1);

export function parseRef(s) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(String(s).trim());
  if (!m) return null;
  return { r: Number(m[2]) - 1, c: colToNum(m[1]) };
}

// "B2:D6", "Prices!A1:E9", "E2" -> { sheet?, r0, c0, r1, c1 }
export function parseRange(s) {
  let str = String(s).trim();
  let sheet;
  const bang = str.lastIndexOf('!');
  if (bang > 0) { sheet = str.slice(0, bang).replace(/^'|'$/g, ''); str = str.slice(bang + 1); }
  const [a, b] = str.split(':');
  const p = parseRef(a), q = b ? parseRef(b) : p;
  if (!p || !q) return null;
  return { sheet, r0: Math.min(p.r, q.r), c0: Math.min(p.c, q.c), r1: Math.max(p.r, q.r), c1: Math.max(p.c, q.c) };
}
export const rangeName = g => refName(g.r0, g.c0) + (g.r0 === g.r1 && g.c0 === g.c1 ? '' : ':' + refName(g.r1, g.c1));

// ---------------------------------------------------------------- tokenizer
const TOKEN = /\s*(?:("(?:[^"]|"")*")|((?:(?:'[^']+'|[A-Za-z_][\w.]*)!)?\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}(?![\w(!]))|((?:'[^']+'|[A-Za-z_][\w.]*)!\$?[A-Za-z]{1,3}\$?\d+)|(\$?[A-Za-z]{1,3}\$?\d+(?![\w(]))|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_][\w.]*)|(<>|<=|>=|[-+*/^&=<>(),:%]))/y;

export function tokenize(src) {
  const out = [];
  TOKEN.lastIndex = 0;
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(src);
    if (!m) throw new SyntaxError('Unexpected "' + src.slice(pos, pos + 8) + '"');
    const start = m.index + m[0].length - m[0].trimStart().length;
    const raw = m[0].trimStart();
    let t;
    if (m[1] !== undefined) t = { type: 'str', v: m[1].slice(1, -1).replace(/""/g, '"') };
    else if (m[2] !== undefined) t = { type: 'cols', v: m[2] };
    else if (m[3] !== undefined) t = { type: 'ref', v: m[3] };
    else if (m[4] !== undefined) t = { type: 'ref', v: m[4] };
    else if (m[5] !== undefined) t = { type: 'num', v: Number(m[5]) };
    else if (m[6] !== undefined) t = { type: 'id', v: m[6].toUpperCase() };
    else t = { type: 'op', v: m[7] };
    t.pos = start;
    t.len = raw.length;
    out.push(t);
    pos = TOKEN.lastIndex;
  }
  return out;
}

function splitSheetRef(v) {
  const bang = v.lastIndexOf('!');
  if (bang < 0) return { sheet: undefined, ref: v };
  return { sheet: v.slice(0, bang).replace(/^'|'$/g, ''), ref: v.slice(bang + 1) };
}

// ------------------------------------------------------------------- parser
export function parse(src) {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v) => toks[i] && toks[i].type === 'op' && toks[i].v === v;
  const expect = (v) => { if (!isOp(v)) throw new SyntaxError(`Expected "${v}"`); i++; };

  function binary(next, ops) {
    return () => {
      let a = next();
      while (toks[i] && toks[i].type === 'op' && ops.includes(toks[i].v)) {
        const op = toks[i++].v;
        a = { t: 'bin', op, a, b: next() };
      }
      return a;
    };
  }
  const primary = () => {
    const t = toks[i++];
    if (!t) throw new SyntaxError('Formula ends unexpectedly');
    if (t.type === 'num') return { t: 'num', v: t.v };
    if (t.type === 'str') return { t: 'str', v: t.v };
    if (t.type === 'cols') {
      // Whole-column range such as E:E or Prices!$A:$C (bounded at evaluation time).
      const { sheet, ref } = splitSheetRef(t.v);
      const [a, b] = ref.replace(/\$/g, '').split(':').map(colToNum);
      return { t: 'range', sheet, r0: 0, c0: Math.min(a, b), r1: Infinity, c1: Math.max(a, b) };
    }
    if (t.type === 'ref') {
      const { sheet, ref } = splitSheetRef(t.v);
      const a = parseRef(ref);
      if (isOp(':')) {
        i++;
        const t2 = toks[i++];
        if (!t2 || t2.type !== 'ref') throw new SyntaxError('Bad range');
        const b = parseRef(splitSheetRef(t2.v).ref);
        return { t: 'range', sheet, r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) };
      }
      return { t: 'ref', sheet, r: a.r, c: a.c };
    }
    if (t.type === 'id') {
      if (isOp('(')) {
        i++;
        const args = [];
        if (!isOp(')')) {
          for (;;) {
            if (isOp(',')) { args.push({ t: 'blank' }); i++; continue; }
            args.push(expr());
            if (isOp(',')) { i++; if (isOp(')')) args.push({ t: 'blank' }); continue; }
            break;
          }
        }
        expect(')');
        return { t: 'fn', name: t.v, args };
      }
      if (t.v === 'TRUE' || t.v === 'FALSE') return { t: 'bool', v: t.v === 'TRUE' };
      return { t: 'name', v: t.v };
    }
    if (t.type === 'op' && t.v === '(') { const e = expr(); expect(')'); return e; }
    throw new SyntaxError(`Unexpected "${t.v}"`);
  };
  const postfix = () => {
    let a = primary();
    while (isOp('%')) { i++; a = { t: 'pct', a }; }
    return a;
  };
  const unary = () => {
    if (isOp('-')) { i++; return { t: 'neg', a: unary() }; }
    if (isOp('+')) { i++; return unary(); }
    return postfix();
  };
  const power = binary(unary, ['^']);
  const mult = binary(power, ['*', '/']);
  const add = binary(mult, ['+', '-']);
  const concat = binary(add, ['&']);
  const compare = binary(concat, ['=', '<>', '<', '>', '<=', '>=']);
  const expr = compare;
  const ast = expr();
  if (i < toks.length) throw new SyntaxError(`Unexpected "${toks[i].v}"`);
  return ast;
}

// --------------------------------------------------------- literal parsing
export function literal(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  if (/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s);
  if (/^[-+]?\$?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || /^[-+]?\$\d+(\.\d+)?$/.test(s)) return Number(s.replace(/[$,]/g, ''));
  if (/^[-+]?\d+(\.\d+)?%$/.test(s)) return Number(s.slice(0, -1)) / 100;
  if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
  return String(raw);
}

// ---------------------------------------------------------------- evaluator
// sheets: [{ name, cells: { A1: raw } }]
export class Evaluator {
  constructor(sheets) {
    this.sheets = sheets;
    this.byName = new Map(sheets.map(s => [s.name.toLowerCase(), s]));
    this.cache = new Map();
    this.active = new Set();
  }

  sheet(name) { return this.byName.get(String(name).toLowerCase()); }
  lastRow(name) {
    let max = 0;
    for (const k of Object.keys(this.sheet(name)?.cells || {})) { const r = Number(/\d+$/.exec(k)?.[0]) - 1; if (r > max) max = r; }
    return max;
  }
  raw(sheetName, r, c) { return this.sheet(sheetName)?.cells[refName(r, c)] ?? ''; }

  value(sheetName, r, c) {
    const key = sheetName + '!' + r + ',' + c;
    if (this.cache.has(key)) return this.cache.get(key);
    const sh = this.sheet(sheetName);
    if (!sh) return err('#REF!');
    const raw = sh.cells[refName(r, c)];
    let v;
    if (typeof raw === 'string' && raw.startsWith('=') && raw.length > 1) {
      if (this.active.has(key)) return err('#CIRC!');
      this.active.add(key);
      try {
        const ast = parse(raw.slice(1));
        v = this.eval(ast, sh.name);
        if (v && v.range) v = v.rows[0]?.[0] ?? null; // implicit intersection (simplified)
        if (v === null) v = 0;
      } catch (e) {
        v = e instanceof SyntaxError ? err('#NAME?') : err('#VALUE!');
      }
      this.active.delete(key);
    } else v = literal(raw);
    this.cache.set(key, v);
    return v;
  }

  eval(n, ctxSheet) {
    switch (n.t) {
      case 'num': case 'str': case 'bool': return n.v;
      case 'blank': return null;
      case 'name': return err('#NAME?');
      case 'ref': {
        const sh = n.sheet ?? ctxSheet;
        if (!this.sheet(sh)) return err('#REF!');
        return this.value(sh, n.r, n.c);
      }
      case 'range': {
        const sh = n.sheet ?? ctxSheet;
        if (!this.sheet(sh)) return err('#REF!');
        const rows = [];
        const r1 = n.r1 === Infinity ? this.lastRow(sh) : n.r1;
        for (let r = n.r0; r <= r1; r++) {
          const row = [];
          for (let c = n.c0; c <= n.c1; c++) row.push(this.value(sh, r, c));
          rows.push(row);
        }
        return { range: true, rows };
      }
      case 'neg': { const a = num(scalar(this.eval(n.a, ctxSheet))); return isErr(a) ? a : -a; }
      case 'pct': { const a = num(scalar(this.eval(n.a, ctxSheet))); return isErr(a) ? a : a / 100; }
      case 'bin': return binop(n.op, scalar(this.eval(n.a, ctxSheet)), scalar(this.eval(n.b, ctxSheet)));
      case 'fn': {
        const f = FUNCS[n.name];
        if (!f) return err('#NAME?');
        const args = n.args.map(a => this.eval(a, ctxSheet));
        return f(args);
      }
    }
    return err('#VALUE!');
  }
}

function scalar(v) { return v && v.range ? (v.rows.length === 1 && v.rows[0].length === 1 ? v.rows[0][0] : err('#VALUE!')) : v; }
function num(v) {
  if (isErr(v)) return v;
  if (v === null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const l = literal(v);
  return typeof l === 'number' ? l : err('#VALUE!');
}
function text(v) {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return formatGeneral(v);
  return String(v);
}
function binop(op, a, b) {
  if (isErr(a)) return a;
  if (isErr(b)) return b;
  if (op === '&') return text(a) + text(b);
  if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
    const c = compare(a, b);
    return { '=': c === 0, '<>': c !== 0, '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op];
  }
  const x = num(a), y = num(b);
  if (isErr(x)) return x;
  if (isErr(y)) return y;
  switch (op) {
    case '+': return x + y;
    case '-': return x - y;
    case '*': return x * y;
    case '/': return y === 0 ? err('#DIV/0!') : x / y;
    case '^': return x ** y;
  }
  return err('#VALUE!');
}
function compare(a, b) {
  if (a === null) a = typeof b === 'string' ? '' : 0;
  if (b === null) b = typeof a === 'string' ? '' : 0;
  const ta = typeof a, tb = typeof b;
  if (ta === 'number' && tb === 'number') return a === b ? 0 : a < b ? -1 : 1;
  if (ta === 'string' && tb === 'string') { const x = a.toLowerCase(), y = b.toLowerCase(); return x === y ? 0 : x < y ? -1 : 1; }
  const rank = v => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2;
  if (ta === tb) return a === b ? 0 : a < b ? -1 : 1;
  return rank(a) - rank(b);
}

function flat(args) {
  const out = [];
  for (const a of args) {
    if (a && a.range) for (const row of a.rows) for (const v of row) out.push({ v, fromRange: true });
    else out.push({ v: a, fromRange: false });
  }
  return out;
}
function numbers(args) {
  const out = [];
  for (const { v, fromRange } of flat(args)) {
    if (isErr(v)) return v;
    if (fromRange) { if (typeof v === 'number') out.push(v); continue; }
    const n = num(v);
    if (isErr(n)) return n;
    out.push(n);
  }
  return out;
}
function cells(a) { return a && a.range ? a.rows.flat() : [a]; }

export function criterion(c) {
  if (typeof c === 'number') return v => typeof v === 'number' ? v === c : literal(v) === c;
  if (typeof c === 'boolean') return v => v === c;
  const s = c === null ? '' : String(c);
  const m = /^(<>|<=|>=|=|<|>)?(.*)$/s.exec(s);
  const op = m[1] || '=';
  const rhs = m[2];
  const rnum = literal(rhs);
  if (typeof rnum === 'number' && rhs !== '') {
    return v => {
      const x = typeof v === 'number' ? v : literal(v);
      if (typeof x !== 'number') return op === '<>';
      return { '=': x === rnum, '<>': x !== rnum, '<': x < rnum, '>': x > rnum, '<=': x <= rnum, '>=': x >= rnum }[op];
    };
  }
  if (rhs === '') return v => (op === '<>' ? v !== null && v !== '' : v === null || v === '');
  const re = new RegExp('^' + rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/~\.\*/g, '\\*') + '$', 'i');
  return v => {
    const t = v === null ? '' : typeof v === 'string' ? v : text(v);
    if (op === '=') return re.test(t);
    if (op === '<>') return !re.test(t);
    const cmp = compare(t, rhs);
    return { '<': cmp < 0, '>': cmp > 0, '<=': cmp <= 0, '>=': cmp >= 0 }[op];
  };
}

function multiCrit(args) {
  // args: [range1, crit1, range2, crit2, ...] -> mask
  const n = cells(args[0]).length;
  const mask = new Array(n).fill(true);
  for (let k = 0; k < args.length; k += 2) {
    const range = cells(args[k]);
    if (range.length !== n) return err('#VALUE!');
    const crit = args[k + 1];
    if (isErr(crit)) return crit;
    const test = criterion(scalar(crit));
    range.forEach((v, i) => { if (!test(v)) mask[i] = false; });
  }
  return mask;
}

const bool = v => { const s = scalar(v); if (isErr(s)) return s; if (typeof s === 'string') { if (/^true$/i.test(s)) return true; if (/^false$/i.test(s)) return false; return err('#VALUE!'); } return !!num(s); };

const FUNCS = {
  SUM: a => { const n = numbers(a); return isErr(n) ? n : n.reduce((x, y) => x + y, 0); },
  AVERAGE: a => { const n = numbers(a); if (isErr(n)) return n; return n.length ? n.reduce((x, y) => x + y, 0) / n.length : err('#DIV/0!'); },
  MIN: a => { const n = numbers(a); return isErr(n) ? n : n.length ? Math.min(...n) : 0; },
  MAX: a => { const n = numbers(a); return isErr(n) ? n : n.length ? Math.max(...n) : 0; },
  COUNT: a => flat(a).filter(({ v, fromRange }) => typeof v === 'number' || (!fromRange && typeof num(v) === 'number')).length,
  COUNTA: a => flat(a).filter(({ v }) => v !== null && v !== '').length,
  COUNTBLANK: a => flat(a).filter(({ v }) => v === null || v === '').length,
  ROUND: ([x, d]) => { const n = num(scalar(x)), k = d === undefined ? 0 : num(scalar(d)); if (isErr(n)) return n; const f = 10 ** k; return Math.round(n * f) / f; },
  ABS: ([x]) => { const n = num(scalar(x)); return isErr(n) ? n : Math.abs(n); },
  IF: ([c, a, b]) => { const t = bool(c); if (isErr(t)) return t; return t ? (a === undefined ? true : scalar(a)) : (b === undefined ? false : scalar(b)); },
  IFERROR: ([a, b]) => { const v = scalar(a); return isErr(v) ? scalar(b) : v; },
  IFNA: ([a, b]) => { const v = scalar(a); return isErr(v) && v.err === '#N/A' ? scalar(b) : v; },
  AND: a => { for (const { v } of flat(a)) { const t = bool(v); if (isErr(t)) return t; if (!t) return false; } return true; },
  OR: a => { for (const { v } of flat(a)) { const t = bool(v); if (isErr(t)) return t; if (t) return true; } return false; },
  NOT: ([a]) => { const t = bool(a); return isErr(t) ? t : !t; },
  CONCAT: a => flat(a).map(({ v }) => text(v)).join(''),
  CONCATENATE: a => flat(a).map(({ v }) => text(v)).join(''),
  UPPER: ([a]) => text(scalar(a)).toUpperCase(),
  LOWER: ([a]) => text(scalar(a)).toLowerCase(),
  LEN: ([a]) => text(scalar(a)).length,
  SUMIF: ([range, crit, sumRange]) => {
    const r = cells(range), s = sumRange ? cells(sumRange) : r;
    const test = criterion(scalar(crit));
    let t = 0;
    r.forEach((v, i) => { if (test(v) && typeof s[i] === 'number') t += s[i]; });
    return t;
  },
  SUMIFS: ([sumRange, ...rest]) => {
    if (rest.length < 2 || rest.length % 2) return err('#VALUE!');
    const s = cells(sumRange);
    const mask = multiCrit(rest);
    if (isErr(mask)) return mask;
    if (mask.length !== s.length) return err('#VALUE!');
    return s.reduce((t, v, i) => t + (mask[i] && typeof v === 'number' ? v : 0), 0);
  },
  COUNTIF: ([range, crit]) => { const test = criterion(scalar(crit)); return cells(range).filter(test).length; },
  COUNTIFS: (a) => { if (a.length % 2) return err('#VALUE!'); const m = multiCrit(a); return isErr(m) ? m : m.filter(Boolean).length; },
  AVERAGEIF: ([range, crit, avgRange]) => {
    const r = cells(range), s = avgRange ? cells(avgRange) : r, test = criterion(scalar(crit));
    const v = s.filter((x, i) => test(r[i]) && typeof x === 'number');
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : err('#DIV/0!');
  },
  AVERAGEIFS: ([avgRange, ...rest]) => {
    const s = cells(avgRange), m = multiCrit(rest);
    if (isErr(m)) return m;
    const v = s.filter((x, i) => m[i] && typeof x === 'number');
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : err('#DIV/0!');
  },
  VLOOKUP: ([key, table, col, approx]) => {
    const k = scalar(key);
    if (isErr(k)) return k;
    if (!table || !table.range) return err('#VALUE!');
    const ci = num(scalar(col));
    if (isErr(ci)) return ci;
    if (ci < 1) return err('#VALUE!');
    if (ci > table.rows[0].length) return err('#REF!');
    const exact = approx !== undefined && approx !== null && !bool(approx);
    const rows = table.rows;
    if (exact) {
      const row = rows.find(r => r[0] !== null && compare(r[0], k) === 0);
      return row ? row[ci - 1] ?? 0 : err('#N/A');
    }
    let hit = -1;
    for (let i = 0; i < rows.length; i++) {
      const v = rows[i][0];
      if (v === null) continue;
      if (typeof v !== typeof k) continue;
      if (compare(v, k) <= 0) hit = i; else break;
    }
    return hit < 0 ? err('#N/A') : rows[hit][ci - 1] ?? 0;
  },
  HLOOKUP: ([key, table, row, approx]) => {
    if (!table || !table.range) return err('#VALUE!');
    const t = { range: true, rows: table.rows[0].map((_, c) => table.rows.map(r => r[c])) };
    return FUNCS.VLOOKUP([key, t, row, approx]);
  },
  MATCH: ([key, range, type]) => {
    const k = scalar(key), list = cells(range);
    const mode = type === undefined ? 1 : num(scalar(type));
    if (mode === 0) { const i = list.findIndex(v => v !== null && compare(v, k) === 0); return i < 0 ? err('#N/A') : i + 1; }
    let hit = -1;
    for (let i = 0; i < list.length; i++) {
      const c = compare(list[i], k);
      if (mode > 0 ? c <= 0 : c >= 0) hit = i; else break;
    }
    return hit < 0 ? err('#N/A') : hit + 1;
  },
  INDEX: ([range, r, c]) => {
    if (!range || !range.range) return err('#VALUE!');
    let ri = num(scalar(r ?? 1)), cix = c === undefined || c === null ? 1 : num(scalar(c));
    if (isErr(ri)) return ri;
    if (range.rows.length === 1 && (c === undefined || c === null)) { cix = ri; ri = 1; }
    const row = range.rows[ri - 1];
    if (!row || cix < 1 || cix > row.length) return err('#REF!');
    return row[cix - 1];
  },
  XLOOKUP: ([key, lookup, ret, notFound]) => {
    const k = scalar(key), list = cells(lookup), out = cells(ret);
    const i = list.findIndex(v => v !== null && compare(v, k) === 0);
    if (i < 0) return notFound === undefined ? err('#N/A') : scalar(notFound);
    return out[i] ?? err('#N/A');
  },

  // ---- text
  TRIM: ([a]) => { const v = scalar(a); return isErr(v) ? v : text(v).replace(/ +/g, ' ').trim(); },
  PROPER: ([a]) => { const v = scalar(a); return isErr(v) ? v : text(v).toLowerCase().replace(/(^|[^a-z])([a-z])/g, (m, p, c) => p + c.toUpperCase()); },
  LEFT: ([a, n]) => { const v = scalar(a), k = n === undefined ? 1 : num(scalar(n)); if (isErr(v)) return v; if (isErr(k)) return k; return k < 0 ? err('#VALUE!') : text(v).slice(0, k); },
  RIGHT: ([a, n]) => { const v = scalar(a), k = n === undefined ? 1 : num(scalar(n)); if (isErr(v)) return v; if (isErr(k)) return k; return k < 0 ? err('#VALUE!') : k === 0 ? '' : text(v).slice(-k); },
  MID: ([a, s, n]) => { const v = scalar(a), st = num(scalar(s)), k = num(scalar(n)); if (isErr(v)) return v; if (isErr(st)) return st; if (isErr(k)) return k; return st < 1 || k < 0 ? err('#VALUE!') : text(v).substr(st - 1, k); },
  FIND: ([f, a, s]) => { const st = s === undefined ? 1 : num(scalar(s)); const i = text(scalar(a)).indexOf(text(scalar(f)), st - 1); return i < 0 ? err('#VALUE!') : i + 1; },
  SEARCH: ([f, a, s]) => { const st = s === undefined ? 1 : num(scalar(s)); const i = text(scalar(a)).toLowerCase().indexOf(text(scalar(f)).toLowerCase(), st - 1); return i < 0 ? err('#VALUE!') : i + 1; },
  SUBSTITUTE: ([a, o, n]) => { const v = scalar(a); if (isErr(v)) return v; const from = text(scalar(o)); return from ? text(v).split(from).join(text(scalar(n))) : text(v); },
  VALUE: ([a]) => { const v = scalar(a); return typeof v === 'number' ? v : num(text(v).trim()); },
  EXACT: ([a, b]) => text(scalar(a)) === text(scalar(b)),
  TEXTJOIN: ([d, skip, ...rest]) => { const sk = bool(skip); return flat(rest).map(({ v }) => v).filter(v => !(sk && (v === null || v === ''))).map(text).join(text(scalar(d))); },

  // ---- math and statistics
  INT: ([x]) => { const n = num(scalar(x)); return isErr(n) ? n : Math.floor(n); },
  MOD: ([x, d]) => { const a = num(scalar(x)), b = num(scalar(d)); if (isErr(a)) return a; if (isErr(b)) return b; return b === 0 ? err('#DIV/0!') : a - b * Math.floor(a / b); },
  ROUNDUP: ([x, d]) => { const n = num(scalar(x)), k = d === undefined ? 0 : num(scalar(d)); if (isErr(n)) return n; const f = 10 ** k; return Math.sign(n) * Math.ceil(Math.abs(n) * f - 1e-9) / f; },
  ROUNDDOWN: ([x, d]) => { const n = num(scalar(x)), k = d === undefined ? 0 : num(scalar(d)); if (isErr(n)) return n; const f = 10 ** k; return Math.sign(n) * Math.floor(Math.abs(n) * f + 1e-9) / f; },
  MEDIAN: a => { const n = numbers(a); if (isErr(n)) return n; if (!n.length) return err('#NUM!'); const s = [...n].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; },
  LARGE: ([r, k]) => { const n = numbers([r]), i = num(scalar(k)); if (isErr(n)) return n; const s = [...n].sort((x, y) => y - x); return i >= 1 && i <= s.length ? s[i - 1] : err('#NUM!'); },
  SMALL: ([r, k]) => { const n = numbers([r]), i = num(scalar(k)); if (isErr(n)) return n; const s = [...n].sort((x, y) => x - y); return i >= 1 && i <= s.length ? s[i - 1] : err('#NUM!'); },
  RANK: ([x, r, o]) => { const v = num(scalar(x)), n = numbers([r]); if (isErr(v)) return v; if (isErr(n)) return n; if (!n.includes(v)) return err('#N/A'); const asc = o !== undefined && num(scalar(o)) !== 0; return 1 + n.filter(y => (asc ? y < v : y > v)).length; },
  SUMPRODUCT: a => {
    const lists = a.map(cells);
    if (lists.some(l => l.length !== lists[0].length)) return err('#VALUE!');
    let t = 0;
    for (let i = 0; i < lists[0].length; i++) t += lists.reduce((p, l) => p * (typeof l[i] === 'number' ? l[i] : typeof l[i] === 'boolean' ? +l[i] : 0), 1);
    return t;
  },
  MAXIFS: ([r, ...rest]) => { const s = cells(r), m = multiCrit(rest); if (isErr(m)) return m; const v = s.filter((x, i) => m[i] && typeof x === 'number'); return v.length ? Math.max(...v) : 0; },
  MINIFS: ([r, ...rest]) => { const s = cells(r), m = multiCrit(rest); if (isErr(m)) return m; const v = s.filter((x, i) => m[i] && typeof x === 'number'); return v.length ? Math.min(...v) : 0; },
  PMT: ([rate, nper, pv, fv, type]) => {
    const r = num(scalar(rate)), n = num(scalar(nper)), p = num(scalar(pv)), f = fv === undefined ? 0 : num(scalar(fv)), t = type === undefined ? 0 : num(scalar(type));
    for (const x of [r, n, p, f, t]) if (isErr(x)) return x;
    if (n === 0) return err('#NUM!');
    if (r === 0) return -(p + f) / n;
    const g = (1 + r) ** n;
    return -(r * (p * g + f)) / ((1 + r * (t ? 1 : 0)) * (g - 1));
  },

  // ---- logic and information
  IFS: a => { if (a.length % 2) return err('#N/A'); for (let i = 0; i < a.length; i += 2) { const t = bool(a[i]); if (isErr(t)) return t; if (t) return scalar(a[i + 1]); } return err('#N/A'); },
  ISBLANK: ([a]) => { const v = scalar(a); return v === null || v === ''; },
  ISNUMBER: ([a]) => typeof scalar(a) === 'number',
  ISTEXT: ([a]) => typeof scalar(a) === 'string',
  ISERROR: ([a]) => isErr(scalar(a)),
  ISNA: ([a]) => { const v = scalar(a); return isErr(v) && v.err === '#N/A'; },
};
export const FUNCTION_NAMES = Object.keys(FUNCS).sort();

// ------------------------------------------------------------- formatting
export function formatGeneral(v) {
  if (!Number.isFinite(v)) return '#NUM!';
  if (Number.isInteger(v)) return String(v);
  const s = String(Number(v.toPrecision(10)));
  return s.length > 11 ? Number(v.toFixed(4)).toString() : s;
}

export function formatValue(v, fmt = {}) {
  if (v === null || v === undefined) return '';
  if (isErr(v)) return v.err;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') {
    const d = fmt.decimals;
    if (fmt.num === 'currency') return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d ?? 2, maximumFractionDigits: d ?? 2 });
    if (fmt.num === 'percent') return (v * 100).toFixed(d ?? 0) + '%';
    if (fmt.num === 'number') return v.toLocaleString('en-US', { minimumFractionDigits: d ?? 2, maximumFractionDigits: d ?? 2 });
    if (d !== undefined) return v.toFixed(d);
    return formatGeneral(v);
  }
  return String(v);
}

// ---------------------------------------------- relative reference shifting
export function shiftFormula(src, dr, dc) {
  if (typeof src !== 'string' || !src.startsWith('=')) return src;
  let toks;
  try { toks = tokenize(src.slice(1)); } catch { return src; }
  let out = '';
  let last = 0;
  const body = src.slice(1);
  for (const t of toks) {
    if (t.type === 'cols') {
      out += body.slice(last, t.pos);
      const bang = t.v.lastIndexOf('!');
      const prefix = bang >= 0 ? t.v.slice(0, bang + 1) : '';
      const parts = t.v.slice(bang + 1).split(':').map(part => {
        const [, abs, col] = /^(\$?)([A-Za-z]{1,3})$/.exec(part);
        const c = abs ? colToNum(col) : colToNum(col) + dc;
        return c < 0 ? null : abs + numToCol(c);
      });
      out += parts.includes(null) ? '#REF!' : prefix + parts.join(':');
      last = t.pos + t.len;
      continue;
    }
    if (t.type !== 'ref') continue;
    out += body.slice(last, t.pos);
    const { sheet, ref } = splitSheetRef(t.v);
    const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(ref);
    let c = colToNum(m[2]), r = Number(m[4]) - 1;
    if (!m[1]) c += dc;
    if (!m[3]) r += dr;
    const prefix = sheet !== undefined ? t.v.slice(0, t.v.lastIndexOf('!') + 1) : '';
    out += c < 0 || r < 0 ? '#REF!' : prefix + m[1] + numToCol(c) + m[3] + (r + 1);
    last = t.pos + t.len;
  }
  out += body.slice(last);
  return '=' + out;
}

// Functions used anywhere in a formula (upper-case names).
export function functionsUsed(src) {
  if (typeof src !== 'string' || !src.startsWith('=')) return [];
  try { return tokenize(src.slice(1)).filter((t, i, a) => t.type === 'id' && a[i + 1]?.v === '(').map(t => t.v); } catch { return []; }
}

// All cell references (normalized, without $) appearing in a formula.
export function refsUsed(src) {
  if (typeof src !== 'string' || !src.startsWith('=')) return [];
  try {
    return tokenize(src.slice(1)).filter(t => t.type === 'ref' || t.type === 'cols').map(t => {
      const { sheet, ref } = splitSheetRef(t.v);
      return (sheet ? sheet + '!' : '') + ref.replace(/\$/g, '').toUpperCase();
    });
  } catch { return []; }
}
