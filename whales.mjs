// Collects Bitfinex margin long and short totals ("Bitfinex whales") for the dashboard. Runs on GitHub Actions.
import fs from 'node:fs';
const DAY = 86400000, sleep = ms => new Promise(r => setTimeout(r, ms));
const EXTRA = ['ZEC', 'HYPE', 'LTC', 'DOT', 'XLM', 'UNI', 'AAVE', 'TRX', 'SUI', 'BCH', 'SHIB'];
const coins = [...new Set(fs.readFileSync('coins.txt', 'utf8').split(/\r?\n/).map(x => x.trim().toUpperCase()).filter(x => x && !x.startsWith('#')).concat(EXTRA))];
const old = fs.existsSync('whales.json') ? JSON.parse(fs.readFileSync('whales.json', 'utf8')) : {};
const PACE = +(process.env.PACE_MS || 7000), WAIT = +(process.env.WAIT_MS || 70000);
async function get(path) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch('https://api-pub.bitfinex.com/v2/stats1/' + path);
    if (r.status === 429) { console.log('rate limited, waiting'); await sleep(WAIT); continue; }
    await sleep(PACE);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j) || j[0] === 'error') throw new Error('api error');
    return j;
  }
  throw new Error('rate limited');
}
// Hourly readings, newest first, reduced to the last reading of each UTC day.
const daily = rows => { const m = new Map(); for (const [t, v] of rows) { const d = Math.floor(t / DAY); if (!m.has(d) || t > m.get(d)[0]) m.set(d, [t, v]); } return [...m.values()].sort((a, b) => a[0] - b[0]).map(([t, v]) => [t, Math.round(v * 100) / 100]); };
const out = { updated: new Date().toISOString(), coins: {}, none: {} };
for (const c of coins) {
  const was = (old.coins || {})[c], skip = (old.none || {})[c];
  if (skip && Date.now() - new Date(skip).getTime() < 7 * DAY) { out.none[c] = skip; continue; }
  const forms = was ? [was.sym] : c.length > 3 ? ['t' + c + ':USD', 't' + c + 'USD'] : ['t' + c + 'USD', 't' + c + ':USD'];
  let done = false;
  for (const sym of forms) {
    try {
      const long = await get('pos.size:1h:' + sym + ':long/hist?limit=2400');
      if (!long.length) continue;
      const short = await get('pos.size:1h:' + sym + ':short/hist?limit=2400');
      out.coins[c] = { sym, long: daily(long), short: daily(short) }; done = true; console.log(c, sym, out.coins[c].long.length, 'days'); break;
    } catch (e) { console.log(c, sym, 'failed:', e.message); if (was) { out.coins[c] = was; done = true; } break; }
  }
  if (!done) { out.none[c] = new Date().toISOString(); console.log(c, 'not published by Bitfinex'); }
}
if (Object.keys(out.coins).length) fs.writeFileSync('whales.json', JSON.stringify(out) + '\n');
console.log('Saved', Object.keys(out.coins).length, 'coins.');
