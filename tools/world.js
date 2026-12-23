// Regenerate the offline English projection from the verified historical pack.
const fs = require('node:fs');
const { verify, parseJSON } = require('./acquire');
const Language = require('../language');
const read = ext => parseJSON(fs.readFileSync('data/cldr-47.' + ext, 'utf8'));
const raw = read('snapshot');
const pack = verify(raw, read('json'), Date.parse(raw.retrieved));
const regions = new Intl.DisplayNames('en', {type:'region', fallback:'none'});
const languages = new Intl.DisplayNames('en', {type:'language', fallback:'none'});
const rows = [];
for (const {atom:{s,p,o},locator} of pack.claims) {
  const name = regions.of(s.slice(10));
  if (!name || !Number.isSafeInteger(Number(o))) continue;
  let metric;
  if (p === 'cldr 47 population') metric = 'population estimate of ' + o;
  else if (p === 'cldr 47 literacy percent') metric = 'literacy estimate of ' + o + ' percent';
  else {
    const lang = languages.of(p.split(' ')[2].replace('_','-'));
    if (!lang) continue;
    metric = lang + ' language share of ' + o + ' percent';
  }
  const object = 'CLDR 47 ' + metric;
  const sentence = name + ' has ' + object + '.';
  // Reject labels that cannot round-trip through controlled English.
  let turn;
  try { turn = Language.parse(sentence); } catch { continue; }
  const a = turn.entries[0]?.atom;
  if (turn.entries.length !== 1 || a?.s !== name || a.p !== 'has' || a.o !== object || a.neg) continue;
  rows.push([sentence, locator]);
}
const js = '/*\n' + fs.readFileSync('data/UNICODE-LICENSE.txt','utf8') + '*/\nconst WorldFacts = ' + JSON.stringify(rows,null,0).replaceAll('],[','],\n[') +
  ';\nif (typeof module !== "undefined") module.exports = WorldFacts;\n';
fs.writeFileSync('world.js',js);
console.log(rows.length,rows.slice(0,3));
