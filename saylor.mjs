// Records the bitcoin purchases of Strategy (Michael Saylor's company, ticker MSTR) from the ledger the company publishes. Runs on GitHub Actions.
import fs from 'node:fs';
const r = await fetch('https://www.strategy.com/ledger', { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'text/html,*/*', 'accept-language': 'en-US,en;q=0.9' } });
if (!r.ok) throw new Error('strategy.com returned HTTP ' + r.status);
const html = await r.text(), m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
if (!m) throw new Error('The ledger page did not contain the expected data block');
const pp = (JSON.parse(m[1]).props || {}).pageProps || {};
const isRows = v => Array.isArray(v) && v.length > 20 && v[0] && 'date_of_purchase' in v[0] && 'btc_holdings' in v[0];
const src = isRows(pp.bitcoinData) ? pp.bitcoinData : Object.values(pp).find(isRows);
if (!src) throw new Error('Could not find the purchase list on the ledger page');
const n = v => typeof v === 'number' && isFinite(v) ? v : null;
const rows = src.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date_of_purchase) && n(x.btc_holdings) !== null && n(x.count) !== null).map(x => {
  const btc = x.sale && x.count > 0 ? -x.count : x.count, price = n(x.purchase_price), usd = n(x.total_purchase_price) !== null ? x.total_purchase_price : price !== null ? Math.abs(btc) * price : null;
  return { date: x.date_of_purchase, btc, price, usd, total: x.btc_holdings, avg: n(x.average_price), cost: n(x.total_acquisition_cost) !== null ? x.total_acquisition_cost * 1e6 : n(x.average_price) !== null ? x.average_price * x.btc_holdings : null };
}).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.total - b.total);
const last = rows[rows.length - 1];
if (rows.length < 50 || !(last.total > 100000) || !(last.avg > 0)) throw new Error('The purchase list looks wrong: ' + rows.length + ' rows, last ' + JSON.stringify(last));
const old = fs.existsSync('saylor.json') ? JSON.parse(fs.readFileSync('saylor.json', 'utf8')) : { rows: [] };
if (rows.length < old.rows.length) throw new Error('Fewer rows than already on file (' + rows.length + ' vs ' + old.rows.length + '), keeping the old file');
const same = JSON.stringify(rows) === JSON.stringify(old.rows);
if (!same) fs.writeFileSync('saylor.json', JSON.stringify({ updated: new Date().toISOString(), rows }) + '\n');
console.log(same ? 'No change.' : 'Saved.', rows.length, 'rows, latest', JSON.stringify(last));
