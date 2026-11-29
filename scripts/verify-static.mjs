// Statinės versijos patikra telefono dydžio ekrane (Playwright emuliacija).
// Naudojimas: node scripts/verify-static.mjs [URL]   (numatytasis https://canvas-video-demo.test/static/)
//
// Svarbu: tai emuliacija – iPhone profilis paleidžia Playwright WebKit su telefono ekranu, UA ir lietimu,
// Android profilis – Google Chrome su Pixel 7 ekranu. Tai ne tikri įrenginiai (nėra iOS tyliojo jungiklio,
// tikro mobiliojo GPU ir pan.).
//
// Tikrinama: site/ nepasenęs (lyginama su public/), nėra horizontalaus slinkimo, WebCodecs H.264, kadrai
// piešiami ir keičiasi, garsas ne tylus, vaizdo nuokrypis nuo garso, pauzė / tęsimas lietimu, nėra
// <video>/<audio>, aiškus pranešimas be WebCodecs (Play išjungtas, media failai nesiunčiami),
// grojimas lėtame tinkle (Chrome CDP, ~1,6 Mbit/s).

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pw from 'playwright-core';
import { COPIED_FILES, renderStaticIndex } from '../lib/static-site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || 'https://canvas-video-demo.test/static/';
const OUT = path.join(ROOT, 'artifacts', 'static');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail !== undefined ? ` – ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

// 0. Ar site/ sutampa su public/ (kad būtų diegiama tai, kas patikrinta).
{
  const stale = COPIED_FILES.filter((f) => !fs.readFileSync(path.join(ROOT, 'site', f)).equals(fs.readFileSync(path.join(ROOT, 'public', f))));
  const indexOk = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8') === renderStaticIndex(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'));
  check('site/ atitinka public/ (paleiskite npm run build:static, jei ne)', !stale.length && indexOk, stale.length || !indexOk ? { stale, indexOk } : 'sutampa');
}

const mediaCounter = () => {
  window.__mediaElementsCreated = 0;
  const orig = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, ...rest) {
    if (/^(video|audio)$/i.test(String(tag))) window.__mediaElementsCreated++;
    return orig.call(this, tag, ...rest);
  };
  const OrigAudio = window.Audio;
  window.Audio = function (...a) { window.__mediaElementsCreated++; return new OrigAudio(...a); };
};

async function launch(engine) {
  return engine === 'chrome'
    ? pw.chromium.launch({ channel: 'chrome', headless: !process.env.HEADED })
    : pw[engine].launch({ headless: !process.env.HEADED });
}

const PROFILES = [
  { id: 'iphone', label: 'iPhone 15 (WebKit emuliacija)', engine: 'webkit', device: 'iPhone 15' },
  { id: 'android', label: 'Pixel 7 (Chrome emuliacija)', engine: 'chrome', device: 'Pixel 7' },
];

for (const prof of PROFILES) {
  const dir = path.join(OUT, prof.id);
  fs.mkdirSync(dir, { recursive: true });
  const browser = await launch(prof.engine);
  const context = await browser.newContext({ ...pw.devices[prof.device] });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.addInitScript(mediaCounter);
  const snap = () => page.evaluate(() => ({ ...window.__demo }));
  const P = `[${prof.id}]`;
  console.log(`\n== ${prof.label}: ${browser.version()}`);
  try {
    await page.goto(URL_, { waitUntil: 'load' });
    const layout = await page.evaluate(() => ({
      vw: window.innerWidth,
      scrollW: document.documentElement.scrollWidth,
      canvasW: Math.round(document.getElementById('screen').getBoundingClientRect().width),
      secure: window.isSecureContext,
      webcodecs: 'VideoDecoder' in window,
    }));
    check(`${P} Nėra horizontalaus slinkimo`, layout.scrollW <= layout.vw, `ekranas ${layout.vw}px, turinys ${layout.scrollW}px, canvas ${layout.canvasW}px`);
    check(`${P} Saugus kontekstas ir WebCodecs`, layout.secure && layout.webcodecs);

    await page.tap('#play');
    await page.waitForFunction(() => window.__demo.drawn > 30, null, { timeout: 20000 });
    const s1 = await snap();
    const shot1 = await page.locator('#screen').screenshot({ path: path.join(dir, 'frame-1.png') });
    await page.waitForTimeout(1500);
    const s2 = await snap();
    const shot2 = await page.locator('#screen').screenshot({ path: path.join(dir, 'frame-2.png') });
    await page.screenshot({ path: path.join(dir, 'page.png'), fullPage: true });
    check(`${P} Kodekas ir šaltinis`, s2.codec && s2.src.includes('statiniai'), `${s2.codec} ${s2.resolution} · ${s2.src}`);
    check(`${P} Laikrodis eina`, Math.abs(s2.clockMs - s1.clockMs - 1500) < 300, `${(s2.clockMs - s1.clockMs).toFixed(0)} ms per 1,5 s`);
    check(`${P} Kadrai piešiami ir keičiasi`, s2.drawn - s1.drawn >= 35 && sha(shot1) !== sha(shot2), `${s2.drawn - s1.drawn} kadrų, išmesta ${s2.dropped}`);
    check(`${P} Garsas ne tylus`, s2.audioRms > 0.01, s2.audioRms.toFixed(3));
    check(`${P} Vaizdo nuokrypis nuo garso < 40 ms`, Math.abs(s2.avDriftAvgMs) < 40, `vid. ${s2.avDriftAvgMs.toFixed(1)} ms`);

    await page.tap('#play');
    await page.waitForTimeout(400);
    const p1 = await snap();
    await page.waitForTimeout(1500);
    const p2 = await snap();
    check(`${P} Pauzė: laikrodis ir kadrai stovi`, Math.abs(p2.clockMs - p1.clockMs) < 20 && p2.drawn === p1.drawn, `${(p2.clockMs - p1.clockMs).toFixed(1)} ms`);
    await page.tap('#play');
    await page.waitForTimeout(1500);
    const r1 = await snap();
    check(`${P} Tęsiant laikrodis nešoka`, r1.clockMs - p2.clockMs > 1100 && r1.clockMs - p2.clockMs < 1800, `${(r1.clockMs - p2.clockMs).toFixed(0)} ms`);

    // Sistema sustabdo ir vėl paleidžia garso kontekstą (kaip iOS perjungiant programėles).
    await page.evaluate(() => window.__demoTest.systemSuspend());
    await page.waitForTimeout(800);
    const sys1 = await page.evaluate(() => ({ state: window.__demo.state, label: window.__demoTest.playLabel(), clockMs: window.__demo.clockMs }));
    await page.evaluate(() => window.__demoTest.systemResume());
    await page.waitForTimeout(1200);
    const sys2 = await page.evaluate(() => ({ state: window.__demo.state, label: window.__demoTest.playLabel(), clockMs: window.__demo.clockMs }));
    check(`${P} Sistemos sustabdymas ir paleidimas atsispindi mygtuke`,
      sys1.state === 'pauzė' && /Tęsti/.test(sys1.label) && sys2.state === 'groja' && /Pauzė/.test(sys2.label) && sys2.clockMs - sys1.clockMs > 800,
      `${sys1.state}/${sys1.label} -> ${sys2.state}/${sys2.label}, laikrodis +${(sys2.clockMs - sys1.clockMs).toFixed(0)} ms`);

    if (process.env.VERIFY_TO_END) {
      await page.waitForFunction(() => window.__demo.state === 'baigta', null, { timeout: 60000 });
      const e = await snap();
      check(`${P} Pabaiga (EOS)`, e.state === 'baigta', `laikrodis ${(e.clockMs / 1000).toFixed(2)} s, nupiešta ${e.drawn}`);
    }
    const media = await page.evaluate(() => ({ inDom: document.querySelectorAll('video, audio').length, created: window.__mediaElementsCreated }));
    check(`${P} Nėra <video>/<audio>`, media.inDom === 0 && media.created === 0, media);
    fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ profile: prof, version: browser.version(), url: URL_, layout, s1, s2, p1, p2, r1, logs }, null, 2));
  } catch (err) {
    check(`${P} Patikra be išimčių`, false, err.message);
    fs.writeFileSync(path.join(dir, 'logs.txt'), logs.join('\n'));
  } finally {
    await browser.close();
  }
}

// Naršyklė be WebCodecs: aiškus pranešimas, Play išjungtas, media failai nesiunčiami.
{
  console.log('\n== Be WebCodecs (Pixel 7, VideoDecoder pašalintas)');
  const browser = await launch('chrome');
  const context = await browser.newContext({ ...pw.devices['Pixel 7'] });
  const page = await context.newPage();
  await page.addInitScript(() => { delete window.VideoDecoder; delete window.EncodedVideoChunk; });
  const requested = [];
  page.on('request', (r) => requested.push(new URL(r.url()).pathname));
  await page.goto(URL_, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  const u = await page.evaluate(() => ({
    visible: !document.getElementById('unsupported').hidden,
    text: document.getElementById('unsupported').innerText,
    playDisabled: document.getElementById('play').disabled,
  }));
  await page.screenshot({ path: path.join(OUT, 'unsupported.png'), fullPage: true });
  const mediaReqs = requested.filter((p) => /\/media\//.test(p));
  check('Be WebCodecs: rodomas aiškus pranešimas', u.visible && /nepalaiko WebCodecs/.test(u.text), u.text.split('\n')[0]);
  check('Be WebCodecs: „Groti“ išjungtas, media failai nesiunčiami', u.playDisabled && mediaReqs.length === 0, { playDisabled: u.playDisabled, mediaReqs });
  await browser.close();
}

// Lėtas tinklas (Chrome CDP): ~1,6 Mbit/s, 150 ms vėlavimas.
{
  console.log('\n== Lėtas tinklas (Pixel 7, ~1,6 Mbit/s, 150 ms)');
  const browser = await launch('chrome');
  const context = await browser.newContext({ ...pw.devices['Pixel 7'] });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 100_000 });
  await page.goto(URL_, { waitUntil: 'load' });
  const t0 = Date.now();
  await page.tap('#play');
  await page.waitForFunction(() => window.__demo.drawn > 0 && window.__demo.state === 'groja', null, { timeout: 30000 });
  const startMs = Date.now() - t0;
  await page.waitForTimeout(8000);
  const s = await page.evaluate(() => ({ ...window.__demo }));
  check('Lėtas tinklas: groja be klaidų', s.clockMs > 5000 && !s.error, `startas po ${startMs} ms, laikrodis ${(s.clockMs / 1000).toFixed(1)} s per 8 s, perbuferizavimų ${s.rebuffers}, srautas ${s.kbps.toFixed(0)} kbit/s, nuokrypis vid. ${s.avDriftAvgMs?.toFixed(1)} ms`);
  await browser.close();
}

// Tinklas lėtesnis už srautą (~0,72 Mbit/s < ~1,1 Mbit/s): turi įvykti perbuferizavimas, po jo grojimas tęsiasi
// ir vaizdas lieka sinchronizuotas su garsu.
{
  console.log('\n== Tinklas lėtesnis už srautą (Pixel 7, ~0,72 Mbit/s, 150 ms)');
  const browser = await launch('chrome');
  const context = await browser.newContext({ ...pw.devices['Pixel 7'] });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 90_000, uploadThroughput: 50_000 });
  await page.goto(URL_, { waitUntil: 'load' });
  await page.tap('#play');
  await page.waitForTimeout(15000);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.waitForFunction(() => window.__demo.state === 'groja', null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  const s = await page.evaluate(() => ({ ...window.__demo }));
  check('Lėtesnis už srautą tinklas: perbuferizuoja ir tęsia sinchronizuotai',
    s.rebuffers > 0 && !s.error && s.state === 'groja' && Math.abs(s.avDriftMs) < 34,
    `perbuferizavimų ${s.rebuffers}, laikrodis ${(s.clockMs / 1000).toFixed(1)} s, paskutinis nuokrypis ${s.avDriftMs?.toFixed(1)} ms, garso išmesta ${s.audioDropped}`);
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ url: URL_, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} patikrų praėjo. Ekrano nuotraukos: artifacts/static/`);
process.exit(failed.length ? 1 : 0);
