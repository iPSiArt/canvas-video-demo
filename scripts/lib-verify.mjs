// Bendros patikrų funkcijos: persukimas ir sinchronizacija pagal turinį.
//
// Po kiekvieno persukimo tikrinama:
//   - pirmas parodytas kadras ne toliau kaip vienas kadras (34 ms) nuo tikslo;
//   - laikrodis po `settleMs` yra tikslas + ~settleMs (grojimas tęsiasi nuo tikslo);
//   - vaizdo nuokrypis nuo garso laikrodžio < 40 ms;
//   - turinys: 1760 Hz pyptelėjimai (AnalyserNode) prasideda ties sveika sekunde pagal garso laikrodį,
//     o balta juosta kadre yra tada ir tik tada, kai kadro PTS mod 1000 < 100 (canvas pikselis).
// Testinis turinys: pyptelėjimas ir balta juosta kiekvienos sekundės pradžioje.

export function createChecker(prefix = '') {
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name: prefix + name, ok: !!ok, detail });
    const d = detail === undefined ? '' : ` – ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${prefix}${name}${d}`);
  };
  return { results, check };
}

export const snap = (page) => page.evaluate(() => ({ ...window.__demo }));
export const probeData = (page) => page.evaluate(() => window.__demoTest.probeData());

const beepPhaseOk = (ms) => {
  const ph = ((ms % 1000) + 1000) % 1000;
  return ph <= 80 || ph >= 985;
};

// `doSeek` atlieka persukimą (pelė, lietimas, klaviatūra ar kabliukas) ir grąžina numatytą tikslą ms.
// Faktinis tikslas imamas iš grotuvo (paskutinis persukimas): pele ar pirštu taškas apvalinamas iki pikselio
// (~50 ms juostoje), todėl numatytas ir faktinis tikslas lyginami su tolerancija `tolMs`, o pirmas kadras,
// laikrodis ir sinchronizacija – su faktiniu.
export async function seekAndCheck(page, check, label, doSeek, { settleMs = 2000, expectEnd = false, tolMs = 150, checkFirst = true } = {}) {
  await page.evaluate(() => window.__demoTest.probeReset());
  const intended = await doSeek();
  await page.waitForTimeout(settleMs);
  const s = await snap(page);
  const p = await probeData(page);
  const last = p.seekFirstFrames.at(-1);
  const target = checkFirst ? (last ? last.target : null) : intended;
  const targetOk = target !== null && Math.abs(target - intended) <= tolMs;
  const firstOk = !checkFirst || (!!last && Math.abs(last.pts - target) <= 34);
  if (expectEnd) {
    check(`${label}: persukta į ${(intended / 1000).toFixed(2)} s ir pasiekta pabaiga`, targetOk && firstOk && s.state === 'baigta' && !s.error,
      { tikslas: target, pirmasKadras: last?.pts, busena: s.state });
    return { target, s, p };
  }
  const advanced = s.clockMs - target;
  const clockOk = s.state === 'groja' && advanced > settleMs - 1000 && advanced < settleMs + 150;
  const driftOk = s.avDriftAvgMs !== null && Math.abs(s.avDriftAvgMs) < 40;
  const beepsAfter = p.beeps.filter((b) => b >= target - 50);
  const beepsOk = beepsAfter.length >= 1 && beepsAfter.every(beepPhaseOk);
  const flashOk = p.flashChecks >= 20 && p.flashMismatch.length === 0;
  check(`${label}: persukta į ${(intended / 1000).toFixed(2)} s, A/V sinchroniška`,
    targetOk && firstOk && clockOk && driftOk && beepsOk && flashOk && !s.error,
    {
      tikslas: target !== null ? Math.round(target) : null,
      pirmasKadras: checkFirst && last ? +last.pts.toFixed(1) : '–',
      laikrodis: Math.round(s.clockMs),
      nuokrypisVid: s.avDriftAvgMs !== null ? +s.avDriftAvgMs.toFixed(1) : null,
      pyptelejimai: beepsAfter,
      juostosKadru: p.flashChecks,
      neatitikimu: p.flashMismatch.length,
      busena: s.state,
    });
  return { target, s, p };
}

// Taškas progreso juostoje pagal dalį (0..1); pasuktame grotuve juosta eina iš viršaus į apačią.
export async function seekPoint(page, frac) {
  return page.evaluate((f) => {
    const r = document.getElementById('seek').getBoundingClientRect();
    const rotated = window.__demoTest.rotated();
    return rotated
      ? { x: r.left + r.width / 2, y: r.top + r.height * f }
      : { x: r.left + r.width * f, y: r.top + r.height / 2 };
  }, frac);
}

export const durationMs = (page) => page.evaluate(() => window.__demo.durationMs);
