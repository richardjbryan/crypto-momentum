// Records BlackRock's iShares Bitcoin Trust (IBIT) holdings once per published day. Runs on GitHub Actions.
// BlackRock only publishes the latest day, so the history in ibit.json builds up from the first run.
import fs from 'node:fs';
const URL_CSV = 'https://www.ishares.com/us/products/333011/ishares-bitcoin-trust-etf/latest-holdings.csv';
const num = s => parseFloat(String(s).replace(/[",$]/g, ''));
const r = await fetch(URL_CSV, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'text/csv,text/plain,*/*', 'accept-language': 'en-US,en;q=0.9' } });
if (!r.ok) throw new Error('iShares returned HTTP ' + r.status);
const text = await r.text(), lines = text.split(/\r?\n/);
const cell = l => (l.match(/("([^"]*)"|[^,]+)/g) || []).map(x => x.replace(/^"|"$/g, ''));
const asOfLine = lines.find(l => l.startsWith('Fund Holdings as of')), soLine = lines.find(l => l.startsWith('Shares Outstanding')), btcLine = lines.find(l => /^"?BTC"?,/.test(l));
if (!asOfLine || !soLine || !btcLine) throw new Error('The holdings file did not have the expected rows. First lines: ' + lines.slice(0, 4).join(' / ').slice(0, 200));
const d = new Date(cell(asOfLine)[1] + ' UTC');
if (isNaN(d)) throw new Error('Could not read the as-of date');
const c = cell(btcLine), day = { date: d.toISOString().slice(0, 10), btc: num(c[7]), mv: num(c[4]), shares: num(cell(soLine)[1]) };
if (!(day.btc > 0) || !(day.shares > 0) || !(day.mv > 0)) throw new Error('Unreadable numbers: ' + JSON.stringify(day));
const old = fs.existsSync('ibit.json') ? JSON.parse(fs.readFileSync('ibit.json', 'utf8')) : { days: [] };
const days = old.days.filter(x => x.date !== day.date).concat(day).sort((a, b) => a.date < b.date ? -1 : 1).slice(-400);
const same = JSON.stringify(days) === JSON.stringify(old.days);
if (!same) fs.writeFileSync('ibit.json', JSON.stringify({ updated: new Date().toISOString(), days }, null, 1) + '\n');
console.log(same ? 'No new day.' : 'Saved', JSON.stringify(day), 'days on file:', days.length);
