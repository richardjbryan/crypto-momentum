// Keeps saylor.json current: the bitcoin purchases of Strategy (Michael Saylor's company, ticker MSTR). Runs on GitHub Actions.
// 1) Tries the full ledger the company publishes. 2) If that page refuses the request, checks the company's live total
// and adds a row when the total has changed. Never fails the run: if nothing can be read, the file is left as it is.
import fs from 'node:fs';
const H = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'text/html,application/json,*/*', 'accept-language': 'en-US,en;q=0.9' };
const old = fs.existsSync('saylor.json') ? JSON.parse(fs.readFileSync('saylor.json', 'utf8')) : { rows: [] };
const n = v => typeof v === 'number' && isFinite(v) ? v : null;
const save = (rows, how) => { if (JSON.stringify(rows) === JSON.stringify(old.rows)) { console.log('No change (' + how + ').'); return; } fs.writeFileSync('saylor.json', JSON.stringify({ updated: new Date().toISOString(), rows }) + '\n'); console.log('Saved (' + how + '):', rows.length, 'rows, latest', JSON.stringify(rows[rows.length - 1])); };
async function ledger() {
  const r = await fetch('https://www.strategy.com/ledger', { headers: H });
  if (!r.ok) throw new Error('ledger page returned HTTP ' + r.status);
  const m = (await r.text()).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('ledger page had no data block');
  const pp = (JSON.parse(m[1]).props || {}).pageProps || {};
  const isRows = v => Array.isArray(v) && v.length > 20 && v[0] && 'date_of_purchase' in v[0] && 'btc_holdings' in v[0];
  const src = isRows(pp.bitcoinData) ? pp.bitcoinData : Object.values(pp).find(isRows);
  if (!src) throw new Error('purchase list not found on the ledger page');
  const rows = src.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date_of_purchase) && n(x.btc_holdings) !== null && n(x.count) !== null).map(x => {
    const btc = x.sale && x.count > 0 ? -x.count : x.count, price = n(x.purchase_price), usd = n(x.total_purchase_price) !== null ? Math.abs(x.total_purchase_price) : price !== null ? Math.abs(btc) * price : null;
    return { date: x.date_of_purchase, btc, price, usd, total: x.btc_holdings, avg: n(x.average_price), cost: n(x.total_acquisition_cost) !== null ? x.total_acquisition_cost * 1e6 : null };
  }).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const last = rows[rows.length - 1];
  if (rows.length < 50 || !(last.total > 100000)) throw new Error('purchase list looks wrong (' + rows.length + ' rows)');
  if (rows.length < old.rows.filter(x => !x.est).length) throw new Error('ledger has fewer rows than the file');
  save(rows, 'full ledger');
}
async function liveTotal() {
  const r = await fetch('https://api.strategy.com/btc/bitcoinKpis', { headers: H });
  if (!r.ok) throw new Error('live total returned HTTP ' + r.status);
  const total = parseFloat(String(((await r.json()).results || {}).btcHoldings).replace(/,/g, '')), last = old.rows[old.rows.length - 1];
  if (!(total > 100000) || !last) throw new Error('live total unreadable');
  if (total === last.total) { console.log('No change (live total ' + total + ').'); return; }
  save(old.rows.concat({ date: new Date().toISOString().slice(0, 10), btc: total - last.total, price: null, usd: null, total, avg: null, cost: null, est: 1 }), 'live total');
}
try { await ledger(); } catch (e) { console.log('Ledger not read: ' + e.message); try { await liveTotal(); } catch (e2) { console.log('Live total not read: ' + e2.message + '. File left as it is.'); } }
