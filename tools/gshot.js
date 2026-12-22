// screenshot the running game (title hidden) to compare with the world preview
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = require('path').resolve(__dirname, '..'), out = process.argv[2], w = +(process.argv[3] || 1100), h = +(process.argv[4] || 760), act = process.argv[5] || '';
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])) + (q.url.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(d); }); }).listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
  const pg = await b.newPage({ viewport: { width: w, height: h } });
  const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => r.fulfill({ path: path.join(root, 'node_modules/three', r.request().url().split('three@0.170.0/')[1]), contentType: 'text/javascript' }));
  await pg.route('https://fonts.**', r => r.abort());
  await pg.goto(`http://localhost:${srv.address().port}/`);
  try { await pg.waitForFunction(() => window.__game, null, { timeout: 120000 }); } catch (e) { console.log('NO GAME', errs); await b.close(); srv.close(); process.exit(1); }
  if (act) await pg.evaluate(act);
  await pg.waitForTimeout(+(process.argv[6] || 4000));
  await pg.screenshot({ path: out });
  console.log(errs.length ? errs : 'no errors');
  await b.close(); srv.close();
});
