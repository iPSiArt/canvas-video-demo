// Statinis šaltinis: lygiai tie patys dvejetainiai paketai, kuriuos siunčia serveris, tik iš anksto
// įrašyti į failus (scripts/build-static.mjs). Grotuvui jis atrodo kaip WebSocket transportas:
// perduoda tas pačias JSON valdymo žinutes ir tuos pačius paketus.
//
// Srauto valdymas kaip serveryje: paketas perduodamas grotuvui tik tada, kai jo PTS ne daugiau kaip
// MAX_LEAD_MS priekyje grotuvo laikrodžio (laikrodį grotuvas siunčia per send({ type: 'clock' })).
// Failai skaitomi srautu (fetch + ReadableStream), todėl grojimas prasideda neparsisiuntus viso failo.
//
// Failo formatas: įrašų seka [ilgis u32 BE][paketas], paketas = [tipas u8][vėliavos u8][PTS f64 BE][duomenys].

const MAX_LEAD_MS = 1500;

class PacketFile {
  constructor(url, signal, onData) {
    this.url = url;
    this.queue = [];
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
        // Atskiras ArrayBuffer kiekvienam paketui – toks pat, kokį duoda WebSocket.
        const msg = buf.slice(off + 4, off + 4 + len).buffer;
        this.queue.push({ pts: new DataView(msg).getFloat64(2), msg });
        off += 4 + len;
      }
      buf = buf.slice(off);
      this.onData();
    }
    this.done = true;
    this.onData();
  }
}

export class StaticSource {
  constructor(baseUrl, { onControl, onPacket, onError }) {
    this.base = baseUrl;
    this.onControl = onControl;
    this.onPacket = onPacket;
    this.onError = onError;
    this.clock = null;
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
      this.onControl({ type: 'hello', src: m.src });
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

  deliver() {
    if (!this.files || this.closed) return;
    const ref = this.clock ?? this.startPts;
    for (const f of this.files) {
      if (f.error) {
        this.close();
        this.onError(`Nepavyko atsisiųsti ${f.url}: ${f.error.message}`);
        return;
      }
      while (f.queue.length && f.queue[0].pts - ref <= MAX_LEAD_MS) {
        this.onPacket(f.queue.shift().msg);
        if (this.closed) return;
      }
    }
    if (!this.eosSent && this.files.every((f) => f.done && !f.queue.length)) {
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
