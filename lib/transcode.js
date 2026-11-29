// ffmpeg argumentai: bet koks šaltinis -> FLV su H.264 (baseline, be B kadrų) + PCM s16le.
// Naudoja ir serveris (gyvas srautas), ir scripts/build-static.mjs (statinė versija),
// todėl abi versijos gauna lygiai tokios pat formos paketus.

export const isUrl = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s);

export function ffmpegArgs(src, {
  fps = 30,
  maxWidth = 1280,
  videoBitrate = '2500k',
  channels = 2,
  sampleRate = 44100,
  loop = false,
  seekMs = 0,
  protocols = 'http,https,tcp,tls,crypto,rtmp,rtmps,rtsp,rtp,udp',
} = {}) {
  const args = ['-hide_banner', '-loglevel', 'warning', '-nostdin'];
  // URL šaltiniams leidžiami tik tinklo protokolai (be file:, concat:, data: ir pan.).
  if (isUrl(src)) args.push('-protocol_whitelist', protocols);
  else if (loop) args.push('-stream_loop', '-1');
  // Persukimas: -ss prieš -i (greitas paieška iki raktinio kadro, tada tikslus dekodavimas iki T);
  // išvesties laikas prasideda nuo 0, todėl serveris prie PTS prideda seekMs.
  // 1 ms anksčiau, kad kadras, esantis lygiai ties tikslu, nebūtų praleistas dėl apvalinimo.
  if (seekMs > 0) args.push('-ss', (Math.max(0, seekMs - 1) / 1000).toFixed(3));
  args.push('-i', src);
  args.push(
    '-map', '0:v:0?', '-map', '0:a:0?',
    // Vaizdas: kvadratiniai pikseliai, ne platesnis nei maxWidth, pastovus FPS.
    '-vf', `scale=w='trunc(min(${maxWidth}\\,iw)/2)*2':h=-2,setsar=1,fps=${fps},format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
    '-profile:v', 'baseline', '-bf', '0', '-g', String(fps * 2), '-sc_threshold', '0',
    '-b:v', videoBitrate, '-maxrate', videoBitrate, '-bufsize', `${parseInt(videoBitrate, 10) * 2}k`,
    // Garsas: PCM s16le, numatyta 44,1 kHz (FLV PCM leidžia tik 44,1/22,05/11,025 kHz).
    // aresample=async=1 užpildo tarpus ir laiko garsą prie laiko žymių.
    '-af', 'aresample=async=1', '-c:a', 'pcm_s16le', '-ar', String(sampleRate), '-ac', String(channels),
    '-f', 'flv', '-flvflags', 'no_duration_filesize', 'pipe:1',
  );
  return args;
}

// Dvejetainis paketas, toks pat kaip WebSocket žinutė: [tipas u8][vėliavos u8][PTS float64 ms][duomenys].
export const KIND_VIDEO_CONFIG = 1;
export const KIND_VIDEO = 2;
export const KIND_AUDIO = 3;

export function packet(kind, flags, pts, payload) {
  const head = Buffer.allocUnsafe(10);
  head[0] = kind;
  head[1] = flags;
  head.writeDoubleBE(pts, 2);
  return Buffer.concat([head, payload]);
}
