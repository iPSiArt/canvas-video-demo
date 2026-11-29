// Minimalus srautinis FLV demultiplekseris.
//
// ffmpeg rašo FLV į stdout; šis parseris skaido baitų srautą į žymes (tags)
// ir grąžina tik tai, ko reikia klientui:
//   - H.264 sekos antraštę (AVCDecoderConfigurationRecord = WebCodecs `description`),
//   - H.264 kadrus AVCC formatu (ilgio prefiksai) su PTS milisekundėmis,
//   - PCM s16le garso paketus su laiko žyme milisekundėmis.
//
// FLV formatas: 9 baitų antraštė + PreviousTagSize0 (4 B), toliau žymės:
//   [tipas u8][duomenų dydis u24][laikas u24][laiko plėtinys u8][stream id u24][duomenys][PreviousTagSize u32]

const TAG_AUDIO = 8;
const TAG_VIDEO = 9;
const TAG_SCRIPT = 18;

const SOUND_FORMAT_PCM_LE = 3;
const VIDEO_CODEC_AVC = 7;

export class FlvDemuxer {
  /**
   * @param {object} handlers
   * @param {(info: {hasAudio: boolean, hasVideo: boolean}) => void} handlers.onHeader
   * @param {(avcC: Buffer) => void} handlers.onVideoConfig
   * @param {(pkt: {pts: number, dts: number, key: boolean, data: Buffer}) => void} handlers.onVideo
   * @param {(pkt: {pts: number, channels: number, bits: number, data: Buffer}) => void} handlers.onAudio
   * @param {(err: Error) => void} handlers.onError
   */
  constructor(handlers) {
    this.h = handlers;
    this.buf = Buffer.alloc(0);
    this.headerDone = false;
    this.failed = false;
  }

  push(chunk) {
    if (this.failed) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    try {
      this.#drain();
    } catch (err) {
      this.failed = true;
      this.h.onError?.(err);
    }
  }

  #drain() {
    if (!this.headerDone) {
      if (this.buf.length < 13) return;
      if (this.buf.toString('latin1', 0, 3) !== 'FLV') throw new Error('Ne FLV srautas');
      const flags = this.buf[4];
      const dataOffset = this.buf.readUInt32BE(5);
      if (this.buf.length < dataOffset + 4) return;
      this.h.onHeader?.({ hasAudio: !!(flags & 0x04), hasVideo: !!(flags & 0x01) });
      this.buf = this.buf.subarray(dataOffset + 4); // + PreviousTagSize0
      this.headerDone = true;
    }

    let off = 0;
    while (this.buf.length - off >= 11) {
      const type = this.buf[off] & 0x1f;
      const size = this.buf.readUIntBE(off + 1, 3);
      const total = 11 + size + 4;
      if (this.buf.length - off < total) break;

      // 24 bitai + 8 bitų plėtinys = 32 bitų laikas milisekundėmis (DTS).
      const ts = (this.buf[off + 7] << 24 | this.buf.readUIntBE(off + 4, 3)) >>> 0;
      const data = this.buf.subarray(off + 11, off + 11 + size);

      if (type === TAG_VIDEO) this.#video(ts, data);
      else if (type === TAG_AUDIO) this.#audio(ts, data);
      else if (type !== TAG_SCRIPT) throw new Error(`Nežinomas FLV žymės tipas ${type}`);

      off += total;
    }
    // Nukopijuojam likutį, kad neišlaikytume didelio buferio nuorodos.
    this.buf = off ? Buffer.from(this.buf.subarray(off)) : this.buf;
  }

  #video(dts, data) {
    if (data.length < 5) return;
    if (data[0] & 0x80) throw new Error('Enhanced FLV (ExVideoTagHeader) nepalaikomas – naudokite H.264');
    const frameType = data[0] >> 4; // 1 = raktinis, 2 = tarpinis
    const codecId = data[0] & 0x0f;
    if (codecId !== VIDEO_CODEC_AVC) throw new Error(`Nepalaikomas FLV video kodekas ${codecId}`);

    const packetType = data[1]; // 0 = sekos antraštė, 1 = NALU, 2 = sekos pabaiga
    // CompositionTime: ženklinis 24 bitų poslinkis (PTS = DTS + CTS).
    let cts = data.readUIntBE(2, 3);
    if (cts & 0x800000) cts -= 0x1000000;
    const payload = data.subarray(5);

    if (packetType === 0) this.h.onVideoConfig?.(Buffer.from(payload));
    else if (packetType === 1) this.h.onVideo?.({ pts: dts + cts, dts, key: frameType === 1, data: payload });
  }

  #audio(ts, data) {
    if (data.length < 2) return;
    const soundFormat = data[0] >> 4;
    if (soundFormat !== SOUND_FORMAT_PCM_LE) throw new Error(`Nepalaikomas FLV garso formatas ${soundFormat}`);
    const bits = data[0] & 0x02 ? 16 : 8;
    const channels = data[0] & 0x01 ? 2 : 1;
    this.h.onAudio?.({ pts: ts, channels, bits, data: data.subarray(1) });
  }
}
