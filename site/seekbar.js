// Progreso juosta: paspaudimas, tempimas (pelė ir lietimas per Pointer Events), klaviatūra fokusuotai juostai.
// Persukama atleidus; tempiant rodoma peržiūros vieta. Kai grotuvas pasuktas 90° (iPhone pseudo-fullscreen),
// juosta ekrane eina iš viršaus į apačią, todėl padėtis skaičiuojama pagal clientY.

const clamp01 = (x) => Math.min(1, Math.max(0, x));

export function fmtTime(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '–:––';
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function createSeekBar(el, { onSeek, onPreview = () => {}, isRotated = () => false }) {
  const played = el.querySelector('.seek-played');
  const buffered = el.querySelector('.seek-buffered');
  const handle = el.querySelector('.seek-handle');
  let duration = 0;
  let position = 0;
  let enabled = false;
  let drag = null; // { pointerId, ms }

  const fracAt = (e) => {
    const r = el.getBoundingClientRect();
    return isRotated() ? clamp01((e.clientY - r.top) / r.height) : clamp01((e.clientX - r.left) / r.width);
  };

  function paint(ms) {
    const f = duration > 0 ? clamp01(ms / duration) : 0;
    played.style.width = `${f * 100}%`;
    handle.style.left = `${f * 100}%`;
    el.setAttribute('aria-valuenow', String(Math.round(ms / 1000)));
    el.setAttribute('aria-valuetext', `${fmtTime(ms)} iš ${fmtTime(duration)}`);
  }

  el.addEventListener('pointerdown', (e) => {
    if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    drag = { pointerId: e.pointerId, ms: fracAt(e) * duration };
    el.classList.add('dragging');
    paint(drag.ms);
    onPreview(drag.ms);
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.ms = fracAt(e) * duration;
    paint(drag.ms);
    onPreview(drag.ms);
  });
  const finish = (e, commit) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const ms = commit ? fracAt(e) * duration : null;
    drag = null;
    el.classList.remove('dragging');
    onPreview(null);
    if (ms !== null) onSeek(ms);
    else paint(position);
  };
  el.addEventListener('pointerup', (e) => finish(e, true));
  el.addEventListener('pointercancel', (e) => finish(e, false));

  el.addEventListener('keydown', (e) => {
    if (!enabled) return;
    if (e.key === 'Home') { e.preventDefault(); onSeek(0); }
    else if (e.key === 'End') { e.preventDefault(); onSeek(duration); }
  });

  return {
    setDuration(ms) {
      duration = ms || 0;
      el.setAttribute('aria-valuemax', String(Math.round(duration / 1000)));
      paint(position);
    },
    setPosition(ms) {
      position = ms || 0;
      if (!drag) paint(position);
    },
    setBuffered(ms) {
      const f = duration > 0 && ms !== null && ms !== undefined ? clamp01(ms / duration) : 0;
      buffered.style.width = `${f * 100}%`;
    },
    setEnabled(on) {
      enabled = !!on;
      el.classList.toggle('disabled', !enabled);
      el.setAttribute('aria-disabled', String(!enabled));
      el.tabIndex = enabled ? 0 : -1;
    },
    get dragging() { return !!drag; },
  };
}
