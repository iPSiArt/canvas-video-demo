// Statinės versijos patikra: kompiuteris (Chrome), iPhone (WebKit emuliacija), Pixel 7 (Chrome emuliacija).
// Naudojimas: node scripts/verify-static.mjs [URL]   (numatytasis https://canvas-video-demo.test/static/)
//   VERIFY_TO_END=1 – papildomai sugroti iki galo; HEADED=1 – rodyti langą.
//
// Svarbu: tai emuliacija – iPhone profilis paleidžia Playwright WebKit su telefono ekranu, UA ir lietimu,
// Android profilis – Google Chrome su Pixel 7 ekranu. Tai ne tikri įrenginiai (nėra iOS tyliojo jungiklio,
// tikro mobiliojo GPU, adreso juostos ir „notch“).
//
// Tikrinama: site/ nepasenęs; išdėstymas be horizontalaus slinkimo; grojimas, garsas, pauzė, sistemos
// sustabdymas; visas ekranas (kompiuteryje ir Pixel – Fullscreen API, iPhone – pseudo režimas su pasukimu ir
// be jo); persukimas pele (paspaudimas, tempimas), lietimu (bakstelėjimas, tempimas), klaviatūra (← → 5 s,
// tarpas), pirmyn ir atgal keliose vietose, pauzės metu, prie pabaigos ir po jos, greiti pakartotiniai;
// A/V sinchronizacija po kiekvieno persukimo pagal turinį (lib-verify.mjs); nėra <video>/<audio>;
// pranešimas be WebCodecs; lėtas tinklas, persukimas į dar neatsiųstą vietą, tinklas lėtesnis už srautą.

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pw from 'playwright-core';
import { COPIED_FILES, renderStaticIndex } from '../lib/static-site.js';
import { createChecker, seekAndCheck, seekPoint, snap, durationMs } from './lib-verify.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || 'https://canvas-video-demo.test/static/';
const OUT = path.join(ROOT, 'artifacts', 'static');
fs.mkdirSync(OUT, { recursive: true });
const { results, check } = createChecker();
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

// 0. Ar site/ sutampa su public/ (kad būtų diegiama tai, kas patikrinta).
{
  const stale = COPIED_FILES.filter((f) => !fs.readFileSync(path.join(ROOT, 'site', f)).equals(fs.readFileSync(path.join(ROOT, 'public', f))));
  const indexOk = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8') === renderStaticIndex(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'));
  check('site/ atitinka public/ (jei ne – npm run build:static)', !stale.length && indexOk, stale.length || !indexOk ? { stale, indexOk } : 'sutampa');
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

const launch = (engine) => (engine === 'chrome'
  ? pw.chromium.launch({ channel: 'chrome', headless: !process.env.HEADED })
  : pw[engine].launch({ headless: !process.env.HEADED }));

const PROFILES = [
  { id: 'desktop', label: 'Kompiuteris 1280×800 (Google Chrome)', engine: 'chrome', context: { viewport: { width: 1280, height: 800 } }, touch: false, fs: 'native' },
  { id: 'iphone', label: 'iPhone 15 (WebKit emuliacija)', engine: 'webkit', context: pw.devices['iPhone 15'], touch: true, fs: 'pseudo' },
  { id: 'android', label: 'Pixel 7 (Chrome emuliacija)', engine: 'chrome', context: pw.devices['Pixel 7'], touch: true, fs: 'native' },
];

// Paspaudimas ar bakstelėjimas pagal profilį.
const press = (page, prof, sel) => (prof.touch ? page.tap(sel) : page.click(sel));
const pressAt = (page, prof, pt) => (prof.touch ? page.touchscreen.tap(pt.x, pt.y) : page.mouse.click(pt.x, pt.y));

for (const prof of PROFILES) {
  const dir = path.join(OUT, prof.id);
  fs.mkdirSync(dir, { recursive: true });
  const browser = await launch(prof.engine);
  const context = await browser.newContext({ ...prof.context });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.addInitScript(mediaCounter);
  const P = `[${prof.id}] `;
  const c = (name, ok, detail) => check(P + name, ok, detail);
  console.log(`\n== ${prof.label}: ${browser.version()}`);
  try {
    await page.goto(URL_, { waitUntil: 'load' });
    const layout = await page.evaluate(() => ({ vw: window.innerWidth, scrollW: document.documentElement.scrollWidth }));
    c('Nėra horizontalaus slinkimo', layout.scrollW <= layout.vw, `ekranas ${layout.vw}px, turinys ${layout.scrollW}px`);

    // Grojimas.
    await press(page, prof, '#play');
    await page.waitForFunction(() => window.__demo.drawn > 30, null, { timeout: 20000 });
    await page.evaluate(() => window.__demoTest.probe(true));
    const s1 = await snap(page);
    const shot1 = await page.locator('#screen').screenshot();
    await page.waitForTimeout(1500);
    const s2 = await snap(page);
    const shot2 = await page.locator('#screen').screenshot();
    await page.screenshot({ path: path.join(dir, 'page.png'), fullPage: true });
    c('Groja: laikrodis eina, kadrai keičiasi, garsas yra', Math.abs(s2.clockMs - s1.clockMs - 1500) < 300 && s2.drawn - s1.drawn >= 35 && sha(shot1) !== sha(shot2) && s2.audioRms > 0.01,
      `${(s2.clockMs - s1.clockMs).toFixed(0)} ms, +${s2.drawn - s1.drawn} kadrų, RMS ${s2.audioRms.toFixed(3)}, nuokrypis vid. ${s2.avDriftAvgMs.toFixed(1)} ms`);
    const dur = await durationMs(page);
    c('Progreso juosta įjungta, trukmė žinoma', dur > 29000 && (await page.evaluate(() => document.getElementById('seek').getAttribute('aria-disabled'))) === 'false',
      `${(dur / 1000).toFixed(2)} s, laikas: ${await page.textContent('#time')}`);

    // Pauzė ir tęsimas mygtuku.
    await press(page, prof, '#play');
    await page.waitForTimeout(400);
    const p1 = await snap(page);
    await page.waitForTimeout(1500);
    const p2 = await snap(page);
    await press(page, prof, '#play');
    await page.waitForTimeout(1500);
    const r1 = await snap(page);
    c('Pauzė stabdo laikrodį ir kadrus, tęsimas be šuolio', Math.abs(p2.clockMs - p1.clockMs) < 20 && p2.drawn === p1.drawn && r1.clockMs - p2.clockMs > 1100 && r1.clockMs - p2.clockMs < 1800,
      `pauzėje +${(p2.clockMs - p1.clockMs).toFixed(1)} ms, tęsiant +${(r1.clockMs - p2.clockMs).toFixed(0)} ms`);

    // Sistema sustabdo ir vėl paleidžia garso kontekstą (kaip iOS perjungiant programėles).
    await page.evaluate(() => window.__demoTest.systemSuspend());
    await page.waitForTimeout(800);
    const sys1 = await page.evaluate(() => ({ state: window.__demo.state, label: window.__demoTest.playLabel(), clockMs: window.__demo.clockMs }));
    await page.evaluate(() => window.__demoTest.systemResume());
    await page.waitForTimeout(1200);
    const sys2 = await page.evaluate(() => ({ state: window.__demo.state, label: window.__demoTest.playLabel(), clockMs: window.__demo.clockMs }));
    c('Sistemos sustabdymas ir paleidimas atsispindi mygtuke',
      sys1.state === 'pauzė' && /Tęsti/.test(sys1.label) && sys2.state === 'groja' && /Pauzė/.test(sys2.label) && sys2.clockMs - sys1.clockMs > 800,
      `${sys1.state}/${sys1.label} -> ${sys2.state}/${sys2.label}`);

    // Visas ekranas.
    await press(page, prof, '#fullscreen');
    await page.waitForFunction(() => window.__demoTest.fullscreenMode() !== null, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const fs1 = await page.evaluate(() => {
      const r = document.getElementById('stage').getBoundingClientRect();
      return {
        mode: window.__demoTest.fullscreenMode(),
        rotated: window.__demoTest.rotated(),
        native: (document.fullscreenElement || document.webkitFullscreenElement)?.id ?? null,
        rect: { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) },
        vw: window.innerWidth, vh: window.innerHeight,
        btn: document.getElementById('fullscreen').getAttribute('aria-label'),
      };
    });
    await page.screenshot({ path: path.join(dir, 'fullscreen.png') });
    const covers = Math.abs(fs1.rect.w - fs1.vw) <= 2 && Math.abs(fs1.rect.h - fs1.vh) <= 2 && fs1.rect.x === 0 && fs1.rect.y === 0;
    const portrait = fs1.vh > fs1.vw;
    c(`Visas ekranas įjungtas (laukta: ${prof.fs})`, fs1.mode === prof.fs && covers && (prof.fs !== 'native' || fs1.native === 'stage') && (prof.fs !== 'pseudo' || fs1.rotated === portrait), fs1);

    if (prof.fs === 'pseudo') {
      // Pasuktame grotuve juosta eina vertikaliai: bakstelėjimas 25 % jos ilgio -> ~7,5 s.
      await seekAndCheck(page, c, 'Pseudo-fullscreen (pasukta): bakstelėjimas juostoje', async () => {
        await pressAt(page, prof, await seekPoint(page, 0.25));
        return Math.round(0.25 * dur);
      });
    }

    await press(page, prof, '#fullscreen');
    await page.waitForFunction(() => window.__demoTest.fullscreenMode() === null, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const fs2 = await page.evaluate(() => ({ mode: window.__demoTest.fullscreenMode(), native: !!(document.fullscreenElement || document.webkitFullscreenElement), style: document.getElementById('stage').getAttribute('style') || '' }));
    c('Visas ekranas išjungtas', fs2.mode === null && !fs2.native && !/rotate/.test(fs2.style), fs2);

    if (prof.fs === 'pseudo') {
      // Telefonas laikomas horizontaliai: pseudo režimas be CSS pasukimo.
      const vp = page.viewportSize();
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await press(page, prof, '#fullscreen');
      await page.waitForTimeout(300);
      const l = await page.evaluate(() => {
        const r = document.getElementById('stage').getBoundingClientRect();
        return { mode: window.__demoTest.fullscreenMode(), rotated: window.__demoTest.rotated(), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight };
      });
      await page.screenshot({ path: path.join(dir, 'fullscreen-landscape.png') });
      await press(page, prof, '#fullscreen');
      await page.waitForTimeout(200);
      const off = await page.evaluate(() => window.__demoTest.fullscreenMode());
      await page.setViewportSize(vp);
      c('Pseudo-fullscreen horizontaliai: be pasukimo, per visą ekraną, išjungiamas', l.mode === 'pseudo' && !l.rotated && Math.abs(l.w - l.vw) <= 2 && Math.abs(l.h - l.vh) <= 2 && off === null, l);

      // Telefonas pasukamas, kol pseudo-fullscreen įjungtas: vertikaliai -> horizontaliai -> vertikaliai.
      const geo = () => page.evaluate(() => {
        const r = document.getElementById('stage').getBoundingClientRect();
        return { rotated: window.__demoTest.rotated(), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight };
      });
      const fits = (g) => Math.abs(g.w - g.vw) <= 2 && Math.abs(g.h - g.vh) <= 2;
      await press(page, prof, '#fullscreen');
      await page.waitForTimeout(300);
      const g1 = await geo();
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await page.waitForTimeout(400);
      const g2 = await geo();
      await page.setViewportSize(vp);
      await page.waitForTimeout(400);
      const g3 = await geo();
      await press(page, prof, '#fullscreen');
      await page.waitForTimeout(200);
      c('Pasukus telefoną viso ekrano metu: pasukimas nuimamas ir grąžinamas, visada per visą ekraną',
        g1.rotated && fits(g1) && !g2.rotated && fits(g2) && g3.rotated && fits(g3), { vertikaliai: g1, horizontaliai: g2, veleVertikaliai: g3 });
    }

    // Persukimas progreso juostoje: paspaudimas / bakstelėjimas 50 %.
    await seekAndCheck(page, c, prof.touch ? 'Bakstelėjimas juostoje' : 'Paspaudimas juostoje', async () => {
      await pressAt(page, prof, await seekPoint(page, 0.5));
      return Math.round(0.5 * dur);
    });

    // Tempimas: pele (kompiuteris) arba pirštu (Pixel – CDP touch įvykiai; Playwright WebKit tokio API neturi).
    if (!prof.touch) {
      await seekAndCheck(page, c, 'Tempimas pele 80 % -> 20 %', async () => {
        const a = await seekPoint(page, 0.8);
        const b = await seekPoint(page, 0.2);
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y);
        console.log(`     tempiant laikas rodė: ${await page.textContent('#time')}`);
        await page.mouse.up();
        return Math.round(0.2 * dur);
      });
    } else if (prof.engine === 'chrome') {
      const cdp = await context.newCDPSession(page);
      await seekAndCheck(page, c, 'Tempimas pirštu 75 % -> 30 %', async () => {
        const a = await seekPoint(page, 0.75);
        const b = await seekPoint(page, 0.3);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
        for (let i = 1; i <= 8; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y }] });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        return Math.round(0.3 * dur);
      });
    }

    // Klaviatūra (kompiuteris): → +5 s, ← -5 s, tarpas – lygiai vienas perjungimas.
    if (!prof.touch) {
      await seekAndCheck(page, c, 'Klavišas →', async () => {
        const base = (await snap(page)).positionMs;
        await page.keyboard.press('ArrowRight');
        return Math.round(base + 5000);
      });
      await seekAndCheck(page, c, 'Klavišas ←', async () => {
        const base = (await snap(page)).positionMs;
        await page.keyboard.press('ArrowLeft');
        return Math.round(base - 5000);
      });
      // Keli → iš eilės (~50 ms): skaičiuojama nuo laukiamo tikslo, iš viso +15 s.
      await seekAndCheck(page, c, 'Trys → iš eilės (+15 s)', async () => {
        await page.evaluate(() => window.__demoTest.seek(3000));
        await page.waitForTimeout(1500);
        const base = (await snap(page)).positionMs;
        for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(50); }
        return Math.round(base + 15000);
      });
      const t0 = (await snap(page)).toggles;
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
      const k1 = await snap(page);
      await page.focus('#play'); // fokusuotas mygtukas neturi gauti antro paspaudimo
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
      const k2 = await snap(page);
      c('Tarpas: pauzė ir tęsimas, po vieną perjungimą (ir su fokusuotu mygtuku)', k1.toggles - t0 === 1 && k1.state === 'pauzė' && k2.toggles - k1.toggles === 1 && k2.state === 'groja',
        { pirmas: k1.state, antras: k2.state, perjungimu: k2.toggles - t0 });
      await page.evaluate(() => document.activeElement?.blur());
    }

    // Persukimas pirmyn ir atgal keliose vietose (kabliukas – tas pats seekTo kaip juostos).
    for (const t of prof.id === 'desktop' ? [20000, 5000, 12345, 0, 27000] : [20000, 5000, 12345]) {
      await seekAndCheck(page, c, 'Persukimas', async () => { await page.evaluate((x) => window.__demoTest.seek(x), t); return t; }, { tolMs: 1 });
    }

    // Persukimas pauzės metu: rodomas tikslo kadras, lieka pauzė; tęsiant groja nuo tikslo.
    await press(page, prof, '#play');
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__demoTest.probeReset());
    await page.evaluate(() => window.__demoTest.seek(10000));
    await page.waitForTimeout(1200);
    const ps = await snap(page);
    const pp = await page.evaluate(() => window.__demoTest.probeData());
    await page.locator('#screen').screenshot({ path: path.join(dir, 'paused-seek-10s.png') });
    c('Persukimas pauzės metu: rodomas tikslo kadras, lieka pauzė',
      ps.state === 'pauzė' && Math.round(ps.positionMs) === 10000 && !!pp.seekFirstFrames[0] && Math.abs(pp.seekFirstFrames[0].pts - 10000) <= 34 && /Tęsti/.test(await page.textContent('#play')),
      { state: ps.state, pozicija: Math.round(ps.positionMs), kadras: pp.seekFirstFrames[0]?.pts });
    await seekAndCheck(page, c, 'Tęsiant po persukimo pauzėje', async () => { await press(page, prof, '#play'); return 10000; }, { checkFirst: false });

    // Greiti pakartotiniai persukimai: galioja paskutinis.
    await seekAndCheck(page, c, 'Penki persukimai iš eilės', async () => {
      await page.evaluate(async () => {
        for (const t of [3000, 9000, 15000, 21000]) { window.__demoTest.seek(t); await new Promise((r) => setTimeout(r, 40)); }
        window.__demoTest.seek(24000);
      });
      return 24000;
    });

    // Prie pabaigos ir po pabaigos.
    await seekAndCheck(page, c, 'Prie pat pabaigos', async () => { await page.evaluate((d) => window.__demoTest.seek(d - 1000), dur); return dur - 1000; }, { settleMs: 2500, expectEnd: true });
    await seekAndCheck(page, c, 'Persukimas po pabaigos (groja vėl)', async () => { await page.evaluate(() => window.__demoTest.seek(4000)); return 4000; });

    if (process.env.VERIFY_TO_END) {
      await page.waitForFunction(() => window.__demo.state === 'baigta', null, { timeout: 60000 });
      const e = await snap(page);
      c('Sugrota iki galo', e.state === 'baigta', `laikrodis ${(e.clockMs / 1000).toFixed(2)} s`);
    }
    const media = await page.evaluate(() => ({ inDom: document.querySelectorAll('video, audio').length, created: window.__mediaElementsCreated }));
    c('Nėra <video>/<audio>', media.inDom === 0 && media.created === 0, media);
    fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ profile: prof.id, version: browser.version(), url: URL_, final: await snap(page), logs }, null, 2));
  } catch (err) {
    c('Patikra be išimčių', false, err.message.split('\n')[0]);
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
    fsDisabled: document.getElementById('fullscreen').disabled,
  }));
  await page.screenshot({ path: path.join(OUT, 'unsupported.png') });
  const mediaReqs = requested.filter((p) => /\/media\//.test(p));
  check('Be WebCodecs: rodomas aiškus pranešimas', u.visible && /nepalaiko WebCodecs/.test(u.text), u.text.split('\n')[0]);
  check('Be WebCodecs: „Groti“ ir visas ekranas išjungti, media failai nesiunčiami', u.playDisabled && u.fsDisabled && mediaReqs.length === 0, { playDisabled: u.playDisabled, fsDisabled: u.fsDisabled, mediaReqs });
  await browser.close();
}

// Lėtas tinklas (Chrome CDP, ~1,6 Mbit/s): groja; persukimas į dar neatsiųstą vietą laukia ir tada groja.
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
  await page.waitForTimeout(4000);
  const s = await snap(page);
  check('Lėtas tinklas: groja be klaidų', s.clockMs > 2500 && !s.error, `startas po ${startMs} ms, laikrodis ${(s.clockMs / 1000).toFixed(1)} s, perbuferizavimų ${s.rebuffers}`);

  await page.evaluate(() => window.__demoTest.probe(true));
  const was = await page.evaluate(() => Math.round(window.__demo.positionMs));
  const tSeek = Date.now();
  await page.evaluate(() => window.__demoTest.seek(26000));
  await page.waitForTimeout(500);
  const waiting = await snap(page);
  await page.waitForFunction(() => window.__demo.state === 'groja' && window.__demo.clockMs > 26300, null, { timeout: 60000 });
  const waitedMs = Date.now() - tSeek;
  await page.waitForTimeout(1500);
  const after = await snap(page);
  const pd = await page.evaluate(() => window.__demoTest.probeData());
  check('Persukimas į dar neatsiųstą vietą: laukia, tada groja sinchroniškai',
    waiting.state === 'persukama' && after.state === 'groja' && Math.abs(after.avDriftAvgMs) < 40 && pd.flashMismatch.length === 0 && !after.error,
    { grojo: was, busenaLaukiant: waiting.state, lauktaMs: waitedMs, laikrodis: Math.round(after.clockMs), nuokrypisVid: +after.avDriftAvgMs.toFixed(1), pyptelejimai: pd.beeps });
  await browser.close();
}

// Tinklas lėtesnis už srautą (~0,72 Mbit/s < ~1,1 Mbit/s): perbuferizuoja, grojimas tęsiasi sinchroniškai.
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
  await page.waitForTimeout(12000);
  // Persukimas atgal, kol vyksta perbuferizavimas (tinklas vis dar lėtas).
  await page.evaluate(() => window.__demoTest.probe(true));
  await page.waitForFunction(() => window.__demo.state === 'buferizuojama', null, { timeout: 15000 });
  const stalled = await snap(page);
  await page.evaluate(() => window.__demoTest.probeReset());
  await page.evaluate(() => window.__demoTest.seek(2000));
  await page.waitForFunction(() => window.__demo.state === 'groja' && window.__demo.clockMs > 2300, null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  const rs = await snap(page);
  const rp = await page.evaluate(() => window.__demoTest.probeData());
  check('Persukimas atgal perbuferizavimo metu: groja nuo tikslo sinchroniškai',
    stalled.state === 'buferizuojama' && rs.state === 'groja' && Math.abs(rs.avDriftAvgMs) < 40 && rp.flashMismatch.length === 0 && !rs.error && rp.seekFirstFrames[0] && Math.abs(rp.seekFirstFrames[0].pts - 2000) <= 34,
    { buvo: `${stalled.state} @ ${(stalled.clockMs / 1000).toFixed(1)} s`, dabar: `${rs.state} @ ${(rs.clockMs / 1000).toFixed(1)} s`, nuokrypisVid: +rs.avDriftAvgMs.toFixed(1), pyptelejimai: rp.beeps });
  await page.waitForTimeout(3000);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.waitForFunction(() => window.__demo.state === 'groja', null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  const s = await snap(page);
  check('Lėtesnis už srautą tinklas: perbuferizuoja ir tęsia sinchronizuotai',
    s.rebuffers > 0 && !s.error && s.state === 'groja' && Math.abs(s.avDriftMs) < 34,
    `perbuferizavimų ${s.rebuffers}, laikrodis ${(s.clockMs / 1000).toFixed(1)} s, paskutinis nuokrypis ${s.avDriftMs?.toFixed(1)} ms, garso išmesta ${s.audioDropped}`);
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ url: URL_, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} patikrų praėjo. Ekrano nuotraukos: artifacts/static/`);
process.exit(failed.length ? 1 : 0);
