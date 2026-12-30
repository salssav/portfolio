/*
 * Make the web versions of the home backgrounds.
 *
 *   node tools/web-images.mjs
 *
 * Reads everything in originals/homeBack (your full-size files, never published)
 * and writes assets/homeBack (what the site uses):
 *   photos  resized so the long side is at most 2400px, saved as JPEG, with all
 *           metadata removed (GPS location, camera, date). Rotation is kept.
 *   videos  copied as they are (compress them first, e.g. with HandBrake).
 * Then it writes js/backgrounds.js, the slideshow list, so a new file only
 * needs to be dropped into originals/homeBack before running this again.
 *
 * Photos are processed by Microsoft Edge (or Chrome) in the background, so no
 * extra software is needed.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'originals', 'homeBack');
const OUT = join(ROOT, 'assets', 'homeBack');
const LIST = join(ROOT, 'js', 'backgrounds.js');
const MAX_SIDE = 2400;
const QUALITY = 0.86;

const PHOTO = /\.(jpe?g|png|webp)$/i;
const VIDEO = /\.(mp4|mov|m4v|webm)$/i;

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

const files = readdirSync(SRC).filter(f => !f.startsWith('.')).sort();
const photos = files.filter(f => PHOTO.test(f));
const videos = files.filter(f => VIDEO.test(f));
const skipped = files.filter(f => !PHOTO.test(f) && !VIDEO.test(f));
if (skipped.length) console.log('Skipping (not a photo or video the web can show):', skipped.join(', '));

// fresh output folder: it only ever holds generated files
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const outName = f => basename(f, extname(f)) + '.jpg';
const kb = n => (n / 1024).toFixed(0) + ' KB';

// tiny local server: serves the originals, receives the processed photos
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url);
  if (req.method === 'GET' && url === '/') { res.end('<!doctype html><title>web-images</title>'); return; }
  if (req.method === 'GET' && url.startsWith('/src/')) {
    const f = basename(url.slice(5));
    if (!photos.includes(f)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', 'image/jpeg');
    res.end(readFileSync(join(SRC, f)));
    return;
  }
  if (req.method === 'POST' && url.startsWith('/out/')) {
    const f = basename(url.slice(5));
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => { writeFileSync(join(OUT, f), Buffer.concat(chunks)); res.end('ok'); });
    return;
  }
  res.statusCode = 404; res.end();
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

if (photos.length) {
  const exe = BROWSERS.find(p => existsSync(p));
  if (!exe) { console.error('Could not find Microsoft Edge or Google Chrome to process the photos.'); process.exit(1); }
  const debugPort = 9500 + Math.floor(Math.random() * 400);
  const browser = spawn(exe, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${join(tmpdir(), 'web-images-' + debugPort)}`, 'about:blank'], { stdio: 'ignore' });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    try { target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(t => t.type === 'page'); } catch {}
  }
  if (!target) { console.error('The browser did not start.'); browser.kill(); process.exit(1); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pending = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  await sleep(500);

  for (const f of photos) {
    // drawing on a canvas applies the photo's rotation and keeps only the pixels: no metadata survives
    const expr = `(async () => {
      const img = new Image();
      img.src = '/src/' + encodeURIComponent(${JSON.stringify(f)});
      await img.decode();
      const s = Math.min(1, ${MAX_SIDE} / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', ${QUALITY}));
      await fetch('/out/' + encodeURIComponent(${JSON.stringify(outName(f))}), { method: 'POST', body: blob });
      return c.width + 'x' + c.height;
    })()`;
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) { console.log(`  ✗ ${f}: could not read it`); continue; }
    const before = statSync(join(SRC, f)).size, after = statSync(join(OUT, outName(f))).size;
    console.log(`  ✓ ${f} → ${outName(f)}  ${r.result.value}  ${kb(before)} → ${kb(after)}`);
  }
  ws.close();
  browser.kill();
}
server.close();

for (const f of videos) {
  // Phones store where a video was shot as text like "+38.7024-009.3920+024.000/".
  // Overwrite every digit of it with 0, in place: same length, so the file still plays.
  const buf = readFileSync(join(SRC, f));
  const text = buf.toString('latin1');
  const iso6709 = /[+-]\d{2}\.\d{2,}[+-]\d{3}\.\d{2,}(?:[+-]\d+(?:\.\d+)?)?\//g;
  let m, wiped = 0;
  while ((m = iso6709.exec(text))) {
    for (let i = 0; i < m[0].length; i++) if (/\d/.test(m[0][i])) buf[m.index + i] = 0x30;
    wiped++;
  }
  writeFileSync(join(OUT, f), buf);
  const size = buf.length;
  console.log(`  ✓ ${f} (video${wiped ? ', location removed' : ''})  ${kb(size)}${size > 6 * 1024 * 1024 ? '  ← heavy: compress it for a faster home page' : ''}`);
}

// the slideshow list
const list = [...photos.filter(f => existsSync(join(OUT, outName(f)))).map(outName), ...videos]
  .map(f => `  'assets/homeBack/${f}'`).join(',\n');
writeFileSync(LIST, `// Made by tools/web-images.mjs: don't edit by hand, run \`node tools/web-images.mjs\` instead.
// Home background slideshow, shown in a random order.
window.HOME_BACKGROUNDS = [
${list}
];
`);
console.log(`\nDone: ${photos.length + videos.length} backgrounds in assets/homeBack, list written to js/backgrounds.js`);
