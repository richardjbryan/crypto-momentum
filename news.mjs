// Collects recent headlines (title, link, date, source) for the dashboard. Runs on GitHub Actions.
import fs from 'node:fs';
const FEEDS = {
  crypto: [['CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/'], ['Cointelegraph', 'https://cointelegraph.com/rss'], ['Decrypt', 'https://decrypt.co/feed']],
  economy: [['Federal Reserve', 'https://www.federalreserve.gov/feeds/press_monetary.xml'], ['CNBC', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258']]
};
const LIMITS = { crypto: [10, 80], economy: [30, 12] };   // [days to keep, max headlines]
const dec = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tag = (x, t) => { const m = x.match(new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>', 'i')); return m ? dec(m[1]) : ''; };
async function feed(name, url) {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; crypto-momentum-dashboard)', accept: 'application/rss+xml, application/xml, text/xml, */*' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const xml = await r.text(), out = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const title = tag(m[0], 'title'), link = tag(m[0], 'link'), d = new Date(tag(m[0], 'pubDate') || tag(m[0], 'dc:date'));
    if (title && /^https:\/\//.test(link) && !isNaN(d)) out.push({ title: title.slice(0, 200), link, date: d.toISOString(), source: name });
  }
  return out;
}
const old = fs.existsSync('news.json') ? JSON.parse(fs.readFileSync('news.json', 'utf8')) : {};
const out = { updated: old.updated || '', failed: [] };
for (const [group, list] of Object.entries(FEEDS)) {
  let items = [];
  for (const [name, url] of list) { try { const got = await feed(name, url); console.log(name, got.length); items = items.concat(got); } catch (e) { console.log(name, 'failed:', e.message); out.failed.push(name); } }
  const [days, max] = LIMITS[group], cut = Date.now() - days * 86400000, seen = new Set();
  items = items.filter(x => new Date(x.date).getTime() >= cut && !seen.has(x.title) && seen.add(x.title)).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, max);
  out[group] = items.length ? items : (old[group] || []);
}
const same = JSON.stringify([out.crypto, out.economy]) === JSON.stringify([old.crypto, old.economy]);
if (!same) { out.updated = new Date().toISOString(); fs.writeFileSync('news.json', JSON.stringify(out, null, 1) + '\n'); }
console.log(same ? 'No change.' : 'Saved ' + out.crypto.length + ' crypto and ' + out.economy.length + ' economy headlines.');
