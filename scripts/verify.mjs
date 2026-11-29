// Galinė patikra naršyklėje per playwright-core.
// Naudojimas: node scripts/verify.mjs [URL]   (numatytasis https://canvas-video-demo.test/)
//   BROWSER=chrome  – įdiegta Google Chrome (numatyta, channel: 'chrome')
//   BROWSER=webkit|firefox – Playwright buildai (įdiegti: npx playwright-core install webkit firefox)
//   VERIFY_TO_END=1 – papildomai laukti šaltinio pabaigos (tinka trumpam failui).
//   HEADED=1        – rodyti naršyklės langą.
//
// Tikrinama: saugus kontekstas, WebCodecs H.264, kadrai piešiami ir keičiasi, garsas neturi
// būti tylus, vaizdo nuokrypis nuo garso laikrodžio mažas, pauzė užšaldo laikrodį ir serveris
// sustabdo srautą, tęsiant laikrodis nešokinėja, puslapyje nesukurtas joks <video>/<audio>,
// uždarius puslapį serveryje nelieka sesijos (ffmpeg).

import fs from 'node:fs';
import crypto from 'node:crypto';
import * as pw from 'playwright-core';
import { seekAndCheck, seekPoint } from './lib-verify.mjs';

const URL_ = process.argv[2] || 'https://canvas-video-demo.test/';
const BROWSER = process.env.BROWSER || 'chrome';
const OUT = `artifacts/${BROWSER}`;
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail !== undefined ? ` – ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

const headless = !process.env.HEADED;
const browser = BROWSER === 'chrome'
  ? await pw.chromium.launch({ channel: 'chrome', headless })
  : await pw[BROWSER].launch({ headless });
console.log(`Naršyklė: ${BROWSER} ${browser.version()}, URL: ${URL_}`);
const context = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

// Skaičiuojam bet kokį bandymą sukurti media elementą.
await page.addInitScript(() => {
  window.__mediaElementsCreated = 0;
  const orig = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, ...rest) {
    if (/^(video|audio)$/i.test(String(tag))) window.__mediaElementsCreated++;
    return orig.call(this, tag, ...rest);
  };
  const OrigAudio = window.Audio;
  window.Audio = function (...a) { window.__mediaElementsCreated++; return new OrigAudio(...a); };
});

const snap = () => page.evaluate(() => ({ ...window.__demo }));
const health = () => page.evaluate(async () => (await fetch('/healthz', { cache: 'no-store' })).json());

try {
  await page.goto(URL_, { waitUntil: 'load' });

  const env = await page.evaluate(async () => ({
    secure: window.isSecureContext,
    webcodecs: 'VideoDecoder' in window,
    h264: 'VideoDecoder' in window ? (await VideoDecoder.isConfigSupported({ codec: 'avc1.42c01f' })).supported : false,
    ua: navigator.userAgent,
  }));
  check('Saugus kontekstas (https arba localhost)', env.secure);
  check('WebCodecs VideoDecoder yra', env.webcodecs);
  check('H.264 avc1.42c01f palaikomas', env.h264, env.ua);

  // Groti – tikras paspaudimas, t. y. vartotojo gestas AudioContext paleidimui.
  await page.click('#play');
  await page.waitForFunction(() => window.__demo.drawn > 30, null, { timeout: 20000 });
  const s1 = await snap();
  const shot1 = await page.locator('#screen').screenshot({ path: `${OUT}/frame-1.png` });
  await page.waitForTimeout(1500);
  const s2 = await snap();
  const shot2 = await page.locator('#screen').screenshot({ path: `${OUT}/frame-2.png` });
  await page.screenshot({ path: `${OUT}/page.png`, fullPage: true });

  check('Kodekas ir raiška', s2.codec && s2.resolution, `${s2.codec} ${s2.resolution}`);
  check('Laikrodis eina (~1,5 s per 1,5 s)', Math.abs(s2.clockMs - s1.clockMs - 1500) < 300, `${(s2.clockMs - s1.clockMs).toFixed(0)} ms`);
  check('Kadrai piešiami (~45 per 1,5 s)', s2.drawn - s1.drawn >= 35, `${s2.drawn - s1.drawn} kadrų, iš viso dekoduota ${s2.decoded}, išmesta ${s2.dropped}`);
  check('Kadrai skiriasi (canvas keičiasi)', sha(shot1) !== sha(shot2), `${sha(shot1)} vs ${sha(shot2)}`);
  check('Garsas ne tylus (AnalyserNode RMS)', s2.audioRms > 0.01, s2.audioRms.toFixed(3));
  check('Vaizdo nuokrypis nuo garso laikrodžio < 40 ms', Math.abs(s2.avDriftAvgMs) < 40, `vid. ${s2.avDriftAvgMs.toFixed(1)} ms, laikrodis: ${s2.clockSource}`);
  check('Garso paketai be išmetimų', s2.audioDropped === 0, `${s2.audioPackets} paketų, išmesta ${s2.audioDropped}, persiderinta ${s2.audioResyncs}`);

  // Pauzė.
  await page.click('#play');
  await page.waitForTimeout(400);
  const p1 = await snap();
  await page.waitForTimeout(2000);
  const p2 = await snap();
  const hp = await health();
  check('Pauzė: laikrodis stovi', Math.abs(p2.clockMs - p1.clockMs) < 20, `${(p2.clockMs - p1.clockMs).toFixed(1)} ms per 2 s`);
  check('Pauzė: nauji kadrai nepiešiami', p2.drawn === p1.drawn, `${p1.drawn} -> ${p2.drawn}`);
  check('Pauzė: serveris stabdo srautą (throttled)', hp.sessions.length === 1 && hp.sessions[0].throttled, hp.sessions);
  check('Pauzė: per 2 s gauta < 200 KB', p2.bytes - p1.bytes < 200_000, `${((p2.bytes - p1.bytes) / 1000).toFixed(0)} KB`);

  // Tęsti.
  await page.click('#play');
  await page.waitForTimeout(1500);
  const r1 = await snap();
  const advanced = r1.clockMs - p2.clockMs;
  check('Tęsiant laikrodis nešoka (~1,5 s)', advanced > 1100 && advanced < 1800, `${advanced.toFixed(0)} ms`);
  check('Tęsiant kadrai vėl piešiami', r1.drawn - p2.drawn >= 30, `${r1.drawn - p2.drawn} kadrų`);
  await page.locator('#screen').screenshot({ path: `${OUT}/frame-3.png` });

  // Ilga pauzė (> 10 s): spec. leidžia naršyklei atlaisvinti neaktyvų dekoderį.
  await page.click('#play');
  await page.waitForTimeout(12000);
  const lp1 = await snap();
  await page.click('#play');
  await page.waitForTimeout(1500);
  const lp2 = await snap();
  check('Po 12 s pauzės vaizdas tęsiasi be klaidų', lp2.drawn - lp1.drawn >= 30 && !lp2.error,
    `${lp2.drawn - lp1.drawn} kadrų, dekoderio atkūrimų ${lp2.decoderResets}, klaida: ${lp2.error || 'nėra'}`);

  // Imituotas dekoderio atlaisvinimas grojant: atkuriama iš GOP buferio.
  const before = await snap();
  await page.evaluate(() => window.__demoTest.simulateReclaim());
  await page.waitForTimeout(1500);
  const after = await snap();
  check('Dekoderio atkūrimas: kadrai piešiami toliau', after.decoderResets === before.decoderResets + 1 && after.drawn - before.drawn >= 30 && !after.error,
    `${after.drawn - before.drawn} kadrų, išmesta ${after.dropped - before.dropped}, nuokrypis vid. ${after.avDriftAvgMs.toFixed(1)} ms`);

  // Paslėpta kortelė: naršyklė nekviečia rAF, o WebSocket ir garsas veikia toliau. Headless režime
  // kortelė lieka „visible“, todėl tai imituojama sustabdant atvaizdavimo ciklą 4 s.
  const h1 = await snap();
  await page.evaluate(() => window.__demoTest.freezeRender(4000));
  await page.waitForTimeout(4000);
  const h2 = await snap();
  await page.waitForTimeout(2000);
  const back = await snap();
  check('Sustabdžius atvaizdavimą 4 s (kaip paslėptoje kortelėje) garsas groja', h2.audioPackets > h1.audioPackets && h2.drawn - h1.drawn <= 2,
    `garso paketų +${h2.audioPackets - h1.audioPackets}, kadrų +${h2.drawn - h1.drawn}`);
  check('Atnaujinus atvaizdavimą vaizdas pasiveja garsą per raktinį kadrą', back.skippedCatchUp > 0 && back.drawn - h2.drawn >= 30 && Math.abs(back.avDriftMs) < 40 && !back.error,
    `praleista paketų ${back.skippedCatchUp}, kadrų +${back.drawn - h2.drawn}, nuokrypis ${back.avDriftMs.toFixed(1)} ms`);

  // Visas ekranas (Fullscreen API konteineriui) – įjungimas ir išjungimas.
  await page.click('#fullscreen');
  await page.waitForFunction(() => window.__demoTest.fullscreenMode() !== null, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  const fsOn = await page.evaluate(() => {
    const r = document.getElementById('stage').getBoundingClientRect();
    return { mode: window.__demoTest.fullscreenMode(), native: (document.fullscreenElement || document.webkitFullscreenElement)?.id ?? null,
      w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight };
  });
  await page.screenshot({ path: `${OUT}/fullscreen.png` });
  // Išjungiama klavišu F (Firefox headless per visą ekraną keičia lango dydį ir Playwright užstringa
  // slinkdamas prie mygtuko; mygtuko kelias patikrintas verify-static.mjs).
  await page.keyboard.press('f');
  await page.waitForFunction(() => window.__demoTest.fullscreenMode() === null, null, { timeout: 5000 }).catch(() => {});
  const fsOff = await page.evaluate(() => ({ mode: window.__demoTest.fullscreenMode(), native: !!(document.fullscreenElement || document.webkitFullscreenElement) }));
  check('Visas ekranas: įjungiamas mygtuku per visą langą, išjungiamas klavišu F', fsOn.mode !== null && Math.abs(fsOn.w - fsOn.vw) <= 2 && Math.abs(fsOn.h - fsOn.vh) <= 2 && fsOff.mode === null && !fsOff.native,
    { režimas: fsOn.mode, elementas: fsOn.native, dydis: `${fsOn.w}×${fsOn.h}`, langas: `${fsOn.vw}×${fsOn.vh}` });

  // Persukimas (serveris paleidžia naują ffmpeg nuo tikslo) ir A/V sinchronizacija pagal turinį.
  await page.evaluate(() => window.__demoTest.probe(true));
  const dur = await page.evaluate(() => window.__demo.durationMs);
  const pid0 = (await health()).sessions[0]?.ffmpegPid;
  for (const t of [40000, 10000, 25345, 0]) {
    // Serveris tikslą pritraukia prie 30 fps tinklelio – faktinis tikslas iki pusės kadro nuo numatyto.
    await seekAndCheck(page, check, 'Persukimas', async () => { await page.evaluate((x) => window.__demoTest.seek(x), t); return t; }, { tolMs: 17 });
  }
  const hs = await health();
  check('Persukus serveryje viena sesija su nauju ffmpeg', hs.sessions.length === 1 && hs.sessions[0].ffmpegPid && hs.sessions[0].ffmpegPid !== pid0,
    { pidPries: pid0, pidPo: hs.sessions[0]?.ffmpegPid });
  await seekAndCheck(page, check, 'Paspaudimas juostoje', async () => {
    const pt = await seekPoint(page, 0.5);
    await page.mouse.click(pt.x, pt.y);
    return Math.round(0.5 * dur);
  });
  await seekAndCheck(page, check, 'Klavišas →', async () => {
    const base = (await snap()).positionMs;
    await page.keyboard.press('ArrowRight');
    return Math.round(base + 5000);
  });
  await seekAndCheck(page, check, 'Klavišas ←', async () => {
    const base = (await snap()).positionMs;
    await page.keyboard.press('ArrowLeft');
    return Math.round(base - 5000);
  });
  // Persukimas pauzės metu: tikslo kadras, lieka pauzė; tęsiant – sinchroniškai nuo tikslo.
  await page.click('#play');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__demoTest.probeReset());
  await page.evaluate(() => window.__demoTest.seek(20000));
  await page.waitForTimeout(1500);
  const ps = await snap();
  const pp = await page.evaluate(() => window.__demoTest.probeData());
  check('Persukimas pauzės metu: tikslo kadras, lieka pauzė', ps.state === 'pauzė' && !!pp.seekFirstFrames[0] && Math.abs(pp.seekFirstFrames[0].pts - pp.seekFirstFrames[0].target) <= 34 && /Tęsti/.test(await page.textContent('#play')),
    { state: ps.state, kadras: pp.seekFirstFrames[0] });
  await seekAndCheck(page, check, 'Tęsiant po persukimo pauzėje', async () => { await page.click('#play'); return 20000; }, { checkFirst: false });

  // Greita persukimų seka: galioja paskutinis, serveryje lieka vienas ffmpeg.
  await seekAndCheck(page, check, 'Penki persukimai iš eilės', async () => {
    await page.evaluate(async () => {
      for (const t of [5000, 15000, 30000, 45000]) { window.__demoTest.seek(t); await new Promise((r) => setTimeout(r, 40)); }
      window.__demoTest.seek(35000);
    });
    return 35000;
  }, { tolMs: 17 });
  const hb = await health();
  check('Po persukimų sekos serveryje vienas ffmpeg procesas', hb.sessions.length === 1 && hb.ffmpegProcesses === 1, { sesijos: hb.sessions.length, ffmpeg: hb.ffmpegProcesses });

  // Keli → iš eilės (~50 ms): skaičiuojama nuo laukiamo tikslo, iš viso +15 s.
  await seekAndCheck(page, check, 'Trys → iš eilės (+15 s)', async () => {
    const base = (await snap()).positionMs;
    for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(50); }
    return Math.round(base + 15000);
  });

  // Tarpas: lygiai vienas perjungimas, taip pat kai fokusas ant mygtuko.
  {
    await page.evaluate(() => document.activeElement?.blur());
    const t0 = (await snap()).toggles;
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    const k1 = await snap();
    await page.focus('#play');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    const k2 = await snap();
    check('Tarpas: po vieną perjungimą (ir su fokusuotu mygtuku)', k1.toggles - t0 === 1 && k1.state === 'pauzė' && k2.toggles - k1.toggles === 1 && k2.state === 'groja',
      { pirmas: k1.state, antras: k2.state, perjungimu: k2.toggles - t0 });
    await page.evaluate(() => document.activeElement?.blur());
  }

  await seekAndCheck(page, check, 'Prie pat pabaigos', async () => { await page.evaluate((d) => window.__demoTest.seek(d - 1000), dur); return dur - 1000; }, { settleMs: 2500, expectEnd: true, tolMs: 17 });
  await seekAndCheck(page, check, 'Persukimas po pabaigos (groja vėl)', async () => { await page.evaluate(() => window.__demoTest.seek(4000)); return 4000; }, { tolMs: 17 });

  // „Iš naujo“: nauja sesija nuo pradžios, serveryje lieka viena sesija.
  await page.click('#restart');
  await page.waitForFunction(() => window.__demo.drawn > 30, null, { timeout: 20000 });
  const rs = await snap();
  const hr = await health();
  check('„Iš naujo“: laikrodis nuo pradžios, viena sesija serveryje', rs.clockMs < 3000 && rs.drawn > 30 && hr.sessions.length === 1 && !rs.error,
    `laikrodis ${(rs.clockMs / 1000).toFixed(2)} s, kadrų ${rs.drawn}, sesijų ${hr.sessions.length}`);

  if (process.env.VERIFY_TO_END) {
    await page.waitForFunction(() => window.__demo.state === 'baigta', null, { timeout: 120000 });
    const e = await snap();
    check('Šaltinio pabaiga (EOS) apdorota', e.state === 'baigta', `laikrodis ${(e.clockMs / 1000).toFixed(2)} s, nupiešta ${e.drawn}`);
  }

  const media = await page.evaluate(() => ({
    inDom: document.querySelectorAll('video, audio').length,
    created: window.__mediaElementsCreated,
  }));
  check('Nėra <video>/<audio> elementų (DOM ir createElement/new Audio)', media.inDom === 0 && media.created === 0, media);

  const final = await snap();
  fs.writeFileSync(`${OUT}/verify-report.json`, JSON.stringify({ browser: BROWSER, version: browser.version(), url: URL_, env, s1, s2, p1, p2, r1, final, results, logs }, null, 2));

  // Uždarius puslapį serveris turi uždaryti sesiją ir ffmpeg.
  await page.close();
  const probe = await context.newPage();
  await probe.goto(new URL('/healthz', URL_).href);
  let sessions = null;
  for (let i = 0; i < 20; i++) {
    sessions = JSON.parse(await probe.evaluate(() => document.body.innerText)).sessions;
    if (sessions.length === 0) break;
    await probe.waitForTimeout(250);
    await probe.reload();
  }
  check('Uždarius puslapį sesija ir ffmpeg baigti', sessions.length === 0, sessions);
} catch (err) {
  check('Patikra be išimčių', false, err.message);
  fs.writeFileSync(`${OUT}/verify-logs.txt`, logs.join('\n'));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} patikrų praėjo. Ekrano nuotraukos ir ataskaita: ${OUT}/`);
if (logs.length) console.log('Naršyklės konsolė:\n' + logs.slice(-15).join('\n'));
process.exit(failed.length ? 1 : 0);
