// Visas ekranas grotuvo konteineriui (canvas + valdikliai).
//
// - Kur yra Fullscreen API elementui (kompiuteriai, Android, iPad) – requestFullscreen() konteineriui,
//   Android papildomai bandoma užrakinti horizontalią orientaciją (screen.orientation.lock).
// - iPhone Safari elemento fullscreen nepalaiko (BCD: „Only available on iPad, not on iPhone“), o
//   orientacijos užrakinimo Safari neturi. Ten – „pseudo“ režimas: konteineris position: fixed per visą
//   langą, o kai telefonas laikomas vertikaliai, konteineris CSS'u pasukamas 90°, kad vaizdas būtų
//   horizontalus. Pasukus patį telefoną horizontaliai, CSS pasukimas nuimamas.
// - Jei natūralus fullscreen atmetamas, naudojamas pseudo režimas.

export function createFullscreen(stage, { onChange = () => {}, forcePseudo = false } = {}) {
  const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
  const fsEnabled = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const canNative = () => !forcePseudo && !isIPhone && fsEnabled && !!(stage.requestFullscreen || stage.webkitRequestFullscreen);
  let mode = null; // 'native' | 'pseudo' | null

  const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

  function enter() {
    if (mode) return;
    if (!canNative()) { enterPseudo(); return; }
    // Kviečiama sinchroniškai vartotojo gesto metu.
    let req;
    try {
      req = stage.requestFullscreen ? stage.requestFullscreen({ navigationUI: 'hide' }) : stage.webkitRequestFullscreen();
    } catch {
      enterPseudo();
      return;
    }
    Promise.resolve(req).then(
      () => { try { screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch {} },
      () => { if (!fsElement()) enterPseudo(); },
    );
  }

  function exit() {
    if (mode === 'pseudo') { exitPseudo(); return; }
    if (fsElement()) {
      try { screen.orientation?.unlock?.(); } catch {}
      const fn = document.exitFullscreen || document.webkitExitFullscreen;
      try { Promise.resolve(fn.call(document)).catch(() => {}); } catch {}
    }
  }

  function syncNative() {
    if (fsElement() === stage) mode = 'native';
    else if (mode === 'native') {
      mode = null;
      try { screen.orientation?.unlock?.(); } catch {}
    }
    onChange(mode);
  }
  document.addEventListener('fullscreenchange', syncNative);
  document.addEventListener('webkitfullscreenchange', syncNative);

  function layoutPseudo() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const rotate = h > w; // vertikalus telefonas – sukame turinį į horizontalų
    stage.classList.toggle('rotated', rotate);
    Object.assign(stage.style, rotate
      ? { width: `${h}px`, height: `${w}px`, left: `${w}px`, top: '0px', transform: 'rotate(90deg)', transformOrigin: 'top left' }
      : { width: `${w}px`, height: `${h}px`, left: '0px', top: '0px', transform: '', transformOrigin: '' });
  }

  function enterPseudo() {
    mode = 'pseudo';
    stage.classList.add('pseudo-fs');
    document.documentElement.classList.add('pseudo-fs-lock');
    layoutPseudo();
    window.addEventListener('resize', layoutPseudo);
    window.addEventListener('orientationchange', layoutPseudo);
    onChange(mode);
  }

  function exitPseudo() {
    window.removeEventListener('resize', layoutPseudo);
    window.removeEventListener('orientationchange', layoutPseudo);
    stage.classList.remove('pseudo-fs', 'rotated');
    document.documentElement.classList.remove('pseudo-fs-lock');
    for (const k of ['width', 'height', 'left', 'top', 'transform', 'transformOrigin']) stage.style[k] = '';
    mode = null;
    onChange(mode);
  }

  return {
    enter,
    exit,
    toggle: () => (mode ? exit() : enter()),
    get mode() { return mode; },
    isRotated: () => mode === 'pseudo' && stage.classList.contains('rotated'),
  };
}
