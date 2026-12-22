// Bundle the whole game (three.js, models, sounds, everything) into ONE offline HTML file that
// runs straight from file:// (no server, no import maps, no internet needed), then zip it.
// Usage: node tools/build.js   ->  dist/Bonestomp.html and dist/Bonestomp.zip
const esbuild = require('esbuild');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist');
(async () => {
  const r = await esbuild.build({
    entryPoints: [path.join(root, 'src/main.js')], bundle: true, format: 'iife', minify: true, write: false,
    target: ['es2020', 'safari15'], legalComments: 'none', logLevel: 'warning', charset: 'utf8',
    plugins: [{   // a model file that doesn't exist yet becomes a stub (the game falls back to the skeleton)
      name: 'missing-models',
      setup(b) {
        b.onResolve({ filter: /models\/\w+\.js$/ }, a => {
          const f = path.resolve(a.resolveDir, a.path);
          if (fs.existsSync(f)) return null;
          console.warn('warning: missing model, stubbed:', a.path);
          return { path: f, namespace: 'missing' };
        });
        b.onLoad({ filter: /.*/, namespace: 'missing' }, () => ({ contents: 'throw new Error("model missing")', loader: 'js' }));
      },
    }],
  });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\n?/, '');
  if (!html.includes('<script type="module" src="src/main.js"></script>')) throw new Error('entry script tag not found');
  html = html.replace('<script type="module" src="src/main.js"></script>', () => `<script>${js}</script>`);
  fs.mkdirSync(path.join(dist, 'web'), { recursive: true });
  // web version: same bundle as a separate classic script (for the hosted page)
  let web = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script type="importmap">[\s\S]*?<\/script>\n?/, '');
  web = web.replace('<script type="module" src="src/main.js"></script>', '<script src="game.js" defer></script>');
  fs.writeFileSync(path.join(dist, 'web/index.html'), web);
  fs.writeFileSync(path.join(dist, 'web/game.js'), r.outputFiles[0].text);
  fs.writeFileSync(path.join(dist, 'Bonestomp.html'), html);
  fs.writeFileSync(path.join(dist, 'README.txt'), [
    'BONESTOMP',
    '',
    'How to play: unzip this folder, then double-click Bonestomp.html.',
    'It opens in your browser and runs completely offline: no install, no server, no internet needed.',
    '(Google Chrome, Edge, Firefox or Safari. If sound is silent, click once inside the game.)',
    '',
    'Tap the foot on the start screen to begin. Then point and the giant foot stomps on its own.',
    'Skeletons steal from your treasure and run for the edge of the table: stomp them and the loot flies back.',
    'Stomp the 3D bubbles for power-ups. Buy shoes and skills in the skill tree to stomp faster.',
    'If the game runs slowly, click "Graphics: fancy" at the top to switch to fast mode.',
    '',
  ].join('\r\n'));
  const zip = path.join(dist, 'Bonestomp.zip');
  if (fs.existsSync(zip)) fs.unlinkSync(zip);
  execFileSync('zip', ['-j', '-9', zip, path.join(dist, 'Bonestomp.html'), path.join(dist, 'README.txt')]);
  const kb = f => (fs.statSync(path.join(dist, f)).size / 1024).toFixed(0) + ' KB';
  console.log('dist/Bonestomp.html', kb('Bonestomp.html'), ' dist/Bonestomp.zip', kb('Bonestomp.zip'));
})().catch(e => { console.error(e.message || e); process.exit(1); });
