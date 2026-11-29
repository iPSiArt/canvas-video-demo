// Statinis šaltinis: lygiai tie patys dvejetainiai paketai, kuriuos siunčia serveris, tik iš anksto
// įrašyti į failus (scripts/build-static.mjs). Grotuvui jis atrodo kaip WebSocket transportas:
// perduoda tas pačias JSON valdymo žinutes ir tuos pačius paketus.
//
// Srauto valdymas kaip serveryje: paketas perduodamas grotuvui tik tada, kai jo PTS ne daugiau kaip
// MAX_LEAD_MS priekyje grotuvo laikrodžio (laikrodį grotuvas siunčia per send({ type: 'clock' })).
// Failai skaitomi srautu (fetch + ReadableStream), todėl grojimas prasideda neparsisiuntus viso failo.
// Paketai saugomi atmintyje (~4 MB), todėl persukti galima į bet kurią jau atsiųstą vietą: vaizdas
// pradedamas nuo artimiausio ankstesnio raktinio kadro, garsas – nuo paketo, kuriame yra tikslo laikas.
// Jei tikslas dar neatsiųstas, laukiama, kol atsiųs.
//
// Failo formatas: įrašų seka [ilgis u32 BE][paketas], paketas = [tipas u8][vėliavos u8][PTS f64 BE][duomenys].

const MAX_LEAD_MS = 1500;
const KIND_VIDEO_CONFIG = 1;
const KIND_VIDEO = 2;

class PacketFile {
  constructor(url, signal, onData) {
    this.url = url;
    this.items = []; // { pts, kind, key, msg }
    this.cursor = 0;
    this.lastPts = -Infinity;
    this.done = false;
    this.error = null;
    this.onData = onData;
    this.read(signal).catch((e) => {
      if (e.name === 'AbortError') return;
      this.error = e;
      this.onData();
    });
  }

  async read(signal) {
    const res = await fetch(this.url, { signal });
    if (!res.ok) throw new Error(`${this.url}: HTTP ${res.status}`);
    const reader = res.body.getReader();
    let buf = new Uint8Array(0);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const merged = new Uint8Array(buf.length + value.length);
      merged.set(buf);
      merged.set(value, buf.length);
      buf = merged;
      let off = 0;
      while (buf.length - off >= 4) {
        const len = ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
        if (buf.length - off - 4 < len) break;
        // Atskiras ArrayBuffer kiekvienam paketui – toks pat, kokį duoda WebSocket. Grotuvas jo neperduoda
        // (transfer) ir nekeičia, todėl tą patį paketą galima perduoti pakartotinai persukus atgal.
        const msg = buf.slice(off + 4, off + 4 + len).buffer;
        const head = new DataView(msg);
        const item = { pts: head.getFloat64(2), kind: head.getUint8(0), key: (head.getUint8(1) & 1) === 1, msg };
        this.items.push(item);
        if (item.kind !== KIND_VIDEO_CONFIG) this.lastPts = Math.max(this.lastPts, item.pts);
        off += 4 + len;
      }
      buf = buf.slice(off);
      this.onData();
    }
    this.done = true;
    this.onData();
  }

  // Indeksas, nuo kurio pradėti grojimą ties `t`: vaizdui – paskutinis raktinis kadras <= t,
  // garsui – paskutinis paketas <= t.
  startIndex(t) {
    let idx = -1;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.kind === KIND_VIDEO_CONFIG) continue;
      if (it.pts > t) break;
      if (it.kind !== KIND_VIDEO || it.key) idx = i;
    }
    if (idx >= 0) return idx;
    const first = this.items.findIndex((it) => it.kind !== KIND_VIDEO_CONFIG);
    return first >= 0 ? first : this.items.length;
  }
}

export class StaticSource {
  constructor(baseUrl, { onControl, onPacket, onError }) {
    this.base = baseUrl;
    this.onControl = onControl;
    this.onPacket = onPacket;
    this.onError = onError;
    this.clock = null;
    this.seekRef = null;
    this.pendingSeek = null;
    this.files = null;
    this.closed = false;
    this.eosSent = false;
    this.abort = new AbortController();
    this.timer = setInterval(() => this.deliver(), 50);
    this.start();
  }

  async start() {
    try {
      const res = await fetch(this.base + 'manifest.json', { signal: this.abort.signal });
      if (!res.ok) throw new Error(`manifest.json: HTTP ${res.status}`);
      const m = await res.json();
      if (this.closed) return;
      this.startPts = m.startPts ?? 0;
      this.durationMs = m.durationMs ?? null;
      this.onControl({ type: 'hello', src: m.src, durationMs: this.durationMs, seekable: this.durationMs > 0 });
      this.onControl({ type: 'info', hasAudio: m.hasAudio, hasVideo: m.hasVideo });
      if (m.hasAudio) this.onControl({ type: 'audio-config', ...m.audio });
      this.files = m.files.map((f) => new PacketFile(this.base + f, this.abort.signal, () => this.deliver()));
    } catch (e) {
      if (e.name !== 'AbortError' && !this.closed) this.onError(`Nepavyko įkelti statinio srauto: ${e.message}`);
    }
  }

  // Grotuvas siunčia laikrodį taip pat, kaip serveriui.
  send(msg) {
    if (msg?.type !== 'clock') return;
    this.clock = typeof msg.t === 'number' && Number.isFinite(msg.t) ? msg.t : null;
    this.deliver();
  }

  seek(t) {
    this.clock = null; // kol grotuvas iš naujo nepradėjo, ribos atskaitos taškas – tikslas
    this.seekRef = t;
    this.pendingSeek = t;
    this.eosSent = false;
    this.deliver();
  }

  // Kiek jau atsisiųsta (ms) – mažiausia iš failų; visiškai atsiųstas failas neriboja.
  bufferedMs() {
    if (!this.files) return 0;
    const ends = this.files.map((f) => (f.done ? Infinity : f.lastPts));
    const m = Math.min(...ends);
    return m === Infinity ? this.durationMs : Math.max(0, m);
  }

  resolveSeek() {
    const t = this.pendingSeek;
    // Laukiam, kol tikslo vieta atsisiųs visuose failuose.
    if (this.files.some((f) => !f.done && f.lastPts < t + 100)) return false;
    this.pendingSeek = null;
    for (const f of this.files) {
      // Vaizdo konfigūracija (avcC) turi pasiekti grotuvą bent kartą, net jei persukta labai anksti.
      if (f.items[0]?.kind === KIND_VIDEO_CONFIG && !f.configSent) {
        f.configSent = true;
        this.onPacket(f.items[0].msg);
      }
      f.cursor = f.startIndex(t);
    }
    return true;
  }

  deliver() {
    if (!this.files || this.closed) return;
    for (const f of this.files) {
      if (f.error) {
        this.close();
        this.onError(`Nepavyko atsisiųsti ${f.url}: ${f.error.message}`);
        return;
      }
    }
    if (this.pendingSeek !== null && !this.resolveSeek()) return;
    const ref = this.clock ?? this.seekRef ?? this.startPts;
    for (const f of this.files) {
      while (f.cursor < f.items.length && f.items[f.cursor].pts - ref <= MAX_LEAD_MS) {
        const it = f.items[f.cursor++];
        if (it.kind === KIND_VIDEO_CONFIG) f.configSent = true;
        this.onPacket(it.msg);
        if (this.closed || this.pendingSeek !== null) return; // grotuvas galėjo persukti ar uždaryti
      }
    }
    if (!this.eosSent && this.files.every((f) => f.done && f.cursor >= f.items.length)) {
      this.eosSent = true;
      this.onControl({ type: 'eos' });
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.abort.abort();
  }
}
