// Emit a portable browser copy, with the same offline policy and no server.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const read = name => readFileSync(join(__dirname, '..', name), 'utf8');
const hash = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
const icon = 'data:image/svg+xml;base64,' + Buffer.from(read('mark.svg')).toString('base64');
const css = read('style.css');
const scripts = [];
let page = read('index.html').replace(/  <script src="([^"]+)" defer><\/script>\n/g, (_, file) => {
  scripts.push(read(file).replaceAll('mark.svg', icon));
  return '';
});
const js = scripts.join('\n;\n');
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw new Error('Unexpected closing tag in source');
page = page.replaceAll('mark.svg', icon)
  .replace("script-src 'self'", 'script-src ' + hash(js))
  .replace("style-src 'self'", 'style-src ' + hash(css))
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + css + '</style>')
  .replace('</body>', () => '<script>' + js + '</script>\n</body>');
process.stdout.write(page);
