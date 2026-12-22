// Open dist/Bonestomp.html straight from file:// (like a double-click), start a run, screenshot.
// Usage: node tools/filetest.js <out.png> [waitMs]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 1100, height: 760 } });
  const errs = []; pg.on('pageerror', e => errs.push('pageerror: ' + e.message)); pg.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  await pg.route('https://fonts.**', r => r.abort());
  await pg.goto('file://' + path.resolve(__dirname, '../dist/Bonestomp.html'));
  await pg.waitForFunction(() => window.__game, null, { timeout: 120000 });
  await pg.evaluate(() => { __game.startRun(); __game.run.energy = 999; });
  if (process.argv[4]) await pg.evaluate(process.argv[4]);
  await pg.waitForTimeout(+(process.argv[3] || 6000));
  await pg.screenshot({ path: process.argv[2] || '/tmp/file.png' });
  console.log(errs.length ? errs.slice(0, 12).join('\n') : 'no errors');
  await b.close();
})();
