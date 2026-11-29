// Statinės versijos (site/) failų sąrašas ir index.html pavertimas. Naudoja scripts/build-static.mjs
// ir scripts/verify-static.mjs (pastarasis tikrina, ar site/ nepasenęs lyginant su public/).

export const COPIED_FILES = ['app.js', 'static-source.js', 'seekbar.js', 'fullscreen.js', 'style.css'];

const LEAD_SERVER = 'Srautas ateina per WebSocket iš ffmpeg. Puslapyje nėra jokio media elemento.';
const LEAD_STATIC = 'Statinė versija: H.264 ir garso paketai su laiko žymėmis iš anksto paruošti ir skaitomi iš failų, ' +
  'serverio nėra. Puslapyje nėra jokio media elemento.';

export function renderStaticIndex(html) {
  if (!html.includes('<body>') || !html.includes(LEAD_SERVER)) {
    throw new Error('public/index.html pasikeitė – atnaujinkite lib/static-site.js žymes');
  }
  return html
    .replace('<body>', '<body data-source="static">')
    .replace(LEAD_SERVER, LEAD_STATIC)
    .replace('<title>Canvas video demo', '<title>Canvas video demo (statinė)');
}
