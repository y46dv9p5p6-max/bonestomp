// Load the dev game, run a JS file in the page, print document.title (the script's output).
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])) + (q.url.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(d); }); }).listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] }); const pg = await b.newPage();
  pg.on('pageerror', e => console.log('ERR', e.message));
  await pg.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => r.fulfill({ path: path.join(root, 'node_modules/three', r.request().url().split('three@0.170.0/')[1]), contentType: 'text/javascript' }));
  await pg.route('https://fonts.**', r => r.abort());
  await pg.goto(`http://localhost:${srv.address().port}/`); await pg.waitForFunction(() => window.__game, null, { timeout: 150000 });
  await pg.evaluate(fs.readFileSync(process.argv[2], 'utf8'));
  console.log((await pg.title()).split(' | ').join('\n')); await b.close(); srv.close();
});
