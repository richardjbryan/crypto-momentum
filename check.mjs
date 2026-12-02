// Daily crypto momentum check. Runs on GitHub Actions (Node 20+), no dependencies.
// Uses the same maths as the dashboard (index.html) and the TradingView indicator.
import fs from 'node:fs';
const window = globalThis;
const DAY = 86400000, FACTOR = 3.0, ATR_LEN = 10;
const FRESH = parseInt(process.env.FRESH_DAYS || '3', 10);
const MODE = process.env.EMAIL_MODE || 'daily';          // 'daily' or 'changes'
const OWNER = process.env.GITHUB_REPOSITORY_OWNER || '';

window.MRA = (function () {
  function step(s, b, f, n) {
    const tr = s.k === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - s.pc), Math.abs(b.l - s.pc));
    const k = s.k + 1, mid = (b.h + b.l) / 2;
    if (k < n) return { k, trSum: s.trSum + tr, atr: null, up: null, pc: b.c };
    if (k === n) { const atr = (s.trSum + tr) / n; return { k, atr, ub: mid + f * atr, lb: mid - f * atr, up: false, pc: b.c }; }
    const atr = (s.atr * (n - 1) + tr) / n, u = mid + f * atr, w = mid - f * atr;
    const lb = (w > s.lb || s.pc < s.lb) ? w : s.lb, ub = (u < s.ub || s.pc > s.ub) ? u : s.ub;
    const up = s.up ? !(b.c < lb) : (b.c > ub);
    return { k, atr, ub, lb, up, pc: b.c };
  }
  function tracker(f, n) {
    return { f, n, s: { k: 0, trSum: 0, pc: 0 }, idx: -1, flipIdx: null, runStart: null, durs: [] };
  }
  function commit(t, b) {
    const ns = step(t.s, b, t.f, t.n); t.idx++;
    if (t.s.up !== null && t.s.up !== undefined && ns.up !== t.s.up) {
      t.flipIdx = t.idx;
      if (ns.up) t.runStart = t.idx; else if (t.runStart !== null) { t.durs.push(t.idx - t.runStart); t.runStart = null; }
    }
    t.s = ns;
  }
  function peek(t, b) {
    const ns = step(t.s, b, t.f, t.n);
    const flipped = t.s.up !== null && t.s.up !== undefined && ns.up !== t.s.up;
    const age = ns.up === null ? null : flipped ? 0 : (t.flipIdx === null ? null : t.idx + 1 - t.flipIdx);
    return { up: ns.up, age };
  }
  function median(a) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function stage(up, age, med) { if (!up) return ''; if (med === null || age === null) return ''; return age <= med / 3 ? 'Early' : age <= med ? 'Mid' : 'Late'; }
  const weekKey = t => Math.floor((t / 86400000 + 3) / 7);
  const monthKey = t => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

  // bars: closed daily candles, oldest first: {t (open ms), o, h, l, c}
  function analyze(bars, factor, atrLen) {
    const D = tracker(factor, atrLen), W = tracker(factor, atrLen), M = tracker(factor, atrLen);
    let wp = null, wk = null, mp = null, mk = null;
    const all = [], dUpS = [];
    let last = null;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      commit(D, b);
      const k1 = weekKey(b.t), k2 = monthKey(b.t);
      if (wk !== k1) { if (wp) commit(W, wp); wp = { h: b.h, l: b.l, c: b.c }; wk = k1; } else { wp.h = Math.max(wp.h, b.h); wp.l = Math.min(wp.l, b.l); wp.c = b.c; }
      if (mk !== k2) { if (mp) commit(M, mp); mp = { h: b.h, l: b.l, c: b.c }; mk = k2; } else { mp.h = Math.max(mp.h, b.h); mp.l = Math.min(mp.l, b.l); mp.c = b.c; }
      const w = peek(W, wp), m = peek(M, mp);
      const dUp = D.s.up === undefined ? null : D.s.up;
      dUpS.push(dUp);
      all.push(dUp === null || w.up === null || m.up === null ? null : (dUp && w.up && m.up));
      if (i === bars.length - 1) {
        const dAge = D.flipIdx === null ? null : D.idx - D.flipIdx;
        last = {
          d: { up: dUp, age: dAge, stage: stage(dUp, dAge, median(D.durs)), med: median(D.durs) },
          w: { up: w.up, age: w.age, stage: stage(w.up, w.age, median(W.durs)), med: median(W.durs) },
          m: { up: m.up, age: m.age, stage: stage(m.up, m.age, median(M.durs)), med: median(M.durs) }
        };
      }
    }
    // Past line-ups: from the day all three turn up to the day that ends.
    const rets = []; let entry = null, since = null;
    for (let i = 1; i < all.length; i++) {
      if (all[i] === true && all[i - 1] === false) { entry = bars[i].c; since = i; }
      else if (all[i] === false && all[i - 1] === true && entry !== null) { rets.push((bars[i].c / entry - 1) * 100); entry = null; since = null; }
    }
    const n = all.length, aligned = n > 0 && all[n - 1] === true;
    const alignedDays = aligned && since !== null ? n - 1 - since : (aligned ? null : null);
    const dFlips = []; for (let i = 1; i < dUpS.length; i++) if (dUpS[i] !== null && dUpS[i - 1] !== null && dUpS[i] !== dUpS[i - 1]) dFlips.push({ t: bars[i].t, up: dUpS[i] });
    return {
      last, aligned, alignedDays, enough: n > 0 && all[n - 1] !== null,
      openGain: aligned && entry !== null ? (bars[n - 1].c / entry - 1) * 100 : null,
      hist: { n: rets.length, win: rets.length ? 100 * rets.filter(r => r > 0).length / rets.length : null, avg: rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : null },
      dFlips
    };
  }
  return { analyze };
})();

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, tries = 3) {
  for (let i = 0; ; i++) {
    const r = await fetch(url);
    if (r.status === 429 && i < tries) { await sleep(1200 * (i + 1)); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
}
// Price sources, tried in this order. Each returns daily candles, oldest first.
const ADAPTERS = [
  { name: 'Coinbase', label: b => b + '-USD',
    async page(b, endMs) { const q = endMs ? '&start=' + new Date(endMs - 299 * DAY).toISOString() + '&end=' + new Date(endMs).toISOString() : ''; const k = await getJSON('https://api.exchange.coinbase.com/products/' + b + '-USD/candles?granularity=86400' + q); return k.map(x => ({ t: x[0] * 1000, o: x[3], h: x[2], l: x[1], c: x[4], closeT: x[0] * 1000 + DAY - 1 })).reverse(); },
    maxPages: 22, full: 290 },
  { name: 'Bitstamp', label: b => b + '/USD',
    async page(b, endMs) { const j = await getJSON('https://www.bitstamp.net/api/v2/ohlc/' + b.toLowerCase() + 'usd/?step=86400&limit=1000' + (endMs ? '&end=' + Math.floor(endMs / 1000) : '')); return j.data.ohlc.map(x => ({ t: x.timestamp * 1000, o: +x.open, h: +x.high, l: +x.low, c: +x.close, closeT: x.timestamp * 1000 + DAY - 1 })); },
    maxPages: 8, full: 990 },
  { name: 'Binance.US', label: b => b + 'USDT',
    async page(b, endMs) { const k = await getJSON('https://api.binance.us/api/v3/klines?symbol=' + b + 'USDT&interval=1d&limit=1000' + (endMs ? '&endTime=' + endMs : '')); return k.map(x => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], closeT: x[6] })); },
    maxPages: 6, full: 990 }
];
async function fetchHistory(a, b) {
  let out = await a.page(b, null);
  if (!out.length) throw new Error('empty');
  for (let p = 1; p < a.maxPages; p++) {
    const k = await a.page(b, out[0].t - DAY);
    const older = k.filter(x => x.t < out[0].t);
    if (!older.length) break;
    out = older.concat(out);
    if (k.length < a.full) break;
  }
  return out;
}
// Use the first source that lists the coin; if it has under ~3 years of history, see whether another has more.
async function fetchCoin(b) {
  let best = null;
  for (const a of ADAPTERS) {
    try { const bars = await fetchHistory(a, b); if (bars.length && (!best || bars.length > best.bars.length)) best = { bars, src: a }; } catch (e) {}
    if (best && best.bars.length >= 1100) break;
  }
  if (!best) throw new Error('not found');
  return best;
}

const coins = fs.readFileSync('coins.txt', 'utf8').split(/\r?\n/).map(x => x.trim().toUpperCase()).filter(x => x && !x.startsWith('#'));
const prev = fs.existsSync('state.json') ? JSON.parse(fs.readFileSync('state.json', 'utf8')) : { coins: {} };
const now = Date.now(), dir = u => u === true ? 'Up' : u === false ? 'Down' : 'n/a';
const pct = v => v === null || v === undefined ? 'n/a' : (v > 0 ? '+' : '') + v.toFixed(1) + '%';
const rows = [], changes = [], state = { updated: new Date(now).toISOString(), coins: {} }, hot = [], newHot = [];
let asOf = '';

const preview = [];
const kindOf = a => !a.enough ? 'Not enough history' : a.aligned && a.alignedDays !== null && a.alignedDays <= FRESH ? 'BUY NOW' : a.aligned ? 'All up' : [a.last.d, a.last.w, a.last.m].filter(x => x.up === true).length === 2 ? '2 of 3 up' : 'Wait';

for (const c of coins) {
  let r;
  try { r = await fetchCoin(c); } catch (e) { rows.push('| ' + c + ' | no price data found | | | | |'); if (prev.coins[c]) state.coins[c] = prev.coins[c]; continue; }
  const closed = r.bars.filter(b => b.closeT < now), a = MRA.analyze(closed, FACTOR, ATR_LEN);
  if (!closed.length || !a.last) { rows.push('| ' + c + ' | not enough history | | | | |'); continue; }
  asOf = new Date(closed[closed.length - 1].t).toISOString().slice(0, 10);
  const L = a.last, ups = [L.d, L.w, L.m].filter(x => x.up === true).length;
  let signal;
  if (!a.enough) signal = 'Not enough history';
  else if (a.aligned && a.alignedDays !== null && a.alignedDays <= FRESH) signal = 'BUY NOW';
  else if (a.aligned) signal = 'All up (day ' + (a.alignedDays === null ? '?' : a.alignedDays) + ')';
  else if (ups === 2) signal = '2 of 3 up';
  else signal = 'Wait';
  const kind = signal.startsWith('All up') ? 'All up' : signal;
  const cur = { d: dir(L.d.up), w: dir(L.w.up), m: dir(L.m.up), signal: kind };
  state.coins[c] = cur;
  if (r.bars.length > closed.length) {
    const la = MRA.analyze(r.bars, FACTOR, ATR_LEN), LL = la.last, lk = kindOf(la);
    for (const [k, name] of [['d', 'Day'], ['w', 'Week'], ['m', 'Month']]) if (dir(LL[k].up) !== cur[k]) preview.push(c + ': ' + name + ' would turn ' + dir(LL[k].up).toUpperCase());
    if (lk !== cur.signal) preview.push(c + ': signal would be ' + lk);
  }
  const p = prev.coins[c];
  if (p) {
    for (const [k, name] of [['d', 'Day'], ['w', 'Week'], ['m', 'Month']]) if (p[k] !== cur[k]) changes.push(c + ': ' + name + ' momentum turned ' + cur[k].toUpperCase() + ' (was ' + p[k] + ')');
    if (p.signal !== cur.signal) changes.push(c + ': signal is now ' + cur.signal + ' (was ' + p.signal + ')');
  }
  if (kind === 'BUY NOW') { hot.push(c); if (!p || p.signal !== 'BUY NOW') newHot.push(c); }
  const cell = (x, unit) => dir(x.up) + (x.age !== null && x.up !== null ? ' ' + x.age + unit : '') + (x.stage ? ', ' + x.stage : '');
  const h = a.hist;
  rows.push('| **' + c + '** | ' + closed[closed.length - 1].c + ' | ' + cell(L.d, 'd') + ' | ' + cell(L.w, 'wk') + ' | ' + cell(L.m, 'mo') + ' | ' + (kind === 'BUY NOW' ? '🔥 **BUY NOW**' : signal) + ' | ' + (h.n ? h.n + ' times, ' + Math.round(h.win) + '% ended higher, avg ' + pct(h.avg) : 'none yet') + ' |');
  await sleep(300);
}

const first = !fs.existsSync('state.json');
const head = hot.length ? '🔥 BUY NOW: ' + hot.join(', ') : 'No fresh buy trigger';
let body = '## ' + head + '\n\nAs of the daily close on ' + asOf + ' (UTC).\n\n';
body += '### What changed since the last check\n\n' + (first ? '_First run, nothing to compare yet._' : changes.length ? changes.map(x => '- ' + x).join('\n') : '_No change._') + '\n\n';
body += '### Live preview (if today closed at the current price)\n\n' + (preview.length ? preview.map(x => '- ' + x).join('\n') : '_Same as the last close._') + '\n\n';
body += '| Coin | Close | Day | Week | Month | Signal | Past times all three lined up |\n|---|---|---|---|---|---|---|\n' + rows.join('\n') + '\n\n';
body += 'BUY NOW means Day, Week and Month momentum are all up and that line-up began within the last ' + FRESH + ' days. It is a rule based on past prices, not a prediction or financial advice.\n';
if (OWNER) body += '\ncc @' + OWNER + '\n';

fs.writeFileSync('state.json', JSON.stringify(state, null, 2) + '\n');
fs.writeFileSync('report.md', body);
const month = new Date(now).toISOString().slice(0, 7);
const out = { notify: String(MODE === 'daily' || first || changes.length > 0), thread: 'Crypto momentum daily status ' + month, newhot: newHot.length ? '🔥 BUY NOW: ' + newHot.join(', ') + ' (' + asOf + ')' : '' };
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => k + '=' + v).join('\n') + '\n');
console.log(body); console.log(out);
