# Tyrimo faktų lentelė (anglų k., 2026-11-29)

Žaliavinė tyrimo medžiaga, iš kurios parašyta README 1 dalis. Šaltiniai: BCD 8.1.11, variklių šaltinis (`main`), GitHub, npm.

# Video in the browser without <video>/<audio>: canvas + Web Audio fact sheet

Probe date: 2026-11-29. Every version number and support entry below comes from a probe run that day. Engine source code was read from the `main` branches (WebKit/WebKit, mozilla-firefox/firefox, chromium/src), so it reflects trunk, not necessarily what a shipped browser does. Lines marked "inferred" or "unverified" are labelled as such.

BCD source: `@mdn/browser-compat-data` **8.1.11** (npm publish 2026-11-26T11:58Z; `__meta.timestamp` 2026-11-26T11:56:15Z). Current releases according to BCD: Chrome 158 (2026-11-17), Edge 158, Firefox and Firefox Android 161 (2026-11-24), Safari and Safari iOS 27.2 (2026-10-26). Safari 27.3 is still beta.

---

## 1. BCD support table (version_added)

| Feature | Chrome | Edge | Firefox | FF Android | Safari | Safari iOS | Notes |
|---|---|---|---|---|---|---|---|
| api.VideoDecoder | 94 | 94 | 130 | **no** | 16.4 | 16.4 | |
| api.AudioDecoder | 94 | 94 | 130 | **no** | **26** | **26** | |
| api.VideoEncoder | 94 | 94 | 130 | no | 16.4 | 16.4 | |
| api.AudioEncoder | 94 | 94 | 130 | no | 26 | 26 | |
| api.VideoFrame | 94 | 94 | 130 | 130 | 16.4 | 16.4 | `.flip`/`.rotation` Chrome 138 only; `.metadata` Chrome 145 only |
| api.EncodedVideoChunk | 94 | 94 | 130 | no | 16.4 | 16.4 | |
| api.EncodedAudioChunk / api.AudioData | 94 | 94 | 130 | no | 26 | 26 | |
| api.ImageDecoder (WebCodecs) | 94 | 94 | 133 | 133 | 27.3 (beta) | 27.3 (beta) | |
| CanvasRenderingContext2D.drawImage | 1 | 12 | 1.5 | 4 | 2 | 1 | BCD has **no VideoFrame-source subfeature** (only ImageBitmap 50/79/42/42/15/15 and SVGImageElement). The WebCodecs spec says VideoFrame is a CanvasImageSource, and the WebGL 1.0 spec includes VideoFrame in `TexImageSource`. Per-browser drawImage(VideoFrame) support is **not in BCD** |
| api.createImageBitmap | 50 | 79 | 42 | 42 | 15 | 15 | |
| api.OffscreenCanvas | 69 | 79 | 105 | 105 | 16.4 | 16.4 | |
| api.WebGL2RenderingContext | 56 | 79 | 51 | 51 | 15 | 15 | texImage2D on FF Android is partial: "Textures from video elements are not supported" (bug 1884282) |
| api.MediaStreamTrackProcessor | 94 (partial) | 94 (partial) | no | no | 18 | 18 | Chrome/Edge note: "Exposed on Window instead of DedicatedWorker" |
| api.VideoTrackGenerator | no | no | no | no | 18 | 18 | |
| api.MediaStreamTrackGenerator (non-standard) | 94 | 94 | no | no | no | no | |
| api.RTCRtpScriptTransform | 141 | 141 | 117 | 117 | 15.4 | 15.4 | |
| RTCRtpReceiver.createEncodedStreams (non-standard) | 86 | 86 | no | no | no | no | |
| AudioContext.createMediaStreamSource | 22 | 12 | 25 | 25 | 11 | 11 | |
| api.AudioContext | 35 | 12 | 25 | 25 | 14.1 | 14.5 | Safari note: "New audio contexts are suspended until the resume() method is called via user action" |
| api.AudioWorklet / AudioWorkletNode | 66 | 79 | 76 | 79 | 14.1 | 14.5 | |
| AudioContext.outputLatency | 102 | 102 | 70 | 79 | **18.4** | **18.4** | |
| AudioContext.getOutputTimestamp | 57 | 79 | 70 | 79 | 14.1 | 14.5 | |
| AudioContext.baseLatency | 58 | 79 | 70 | 79 | 14.1 | 14.5 | |
| api.WakeLock (screen) | 84 | 84 | 126 | 126 | 16.4 | 18.4 | iOS 16.4–18.3 was partial: "Does not work in standalone Home Screen Web Apps" (webkit.org/b/254545) |
| api.WebSocket | 5 | 12 | 11 | 14 | 5 | 4.2 | Firefox note: "Message size limited to 16 MB" (bug 711205) |
| api.WebSocketStream | 124 | 124 | no | no | no | no | experimental |
| api.WebTransport | 97 | 97 | 114 | 114 | 26.4 | 26.4 | |
| javascript.builtins.SharedArrayBuffer | 68 | 79 | 79 | 79 | 15.2 | 15.2 | |
| api.crossOriginIsolated | 87 | 87 | 72 | 79 | 15.2 | 15.2 | |
| COOP / COEP headers | 83 | 83 | 79 | 79 | 15.2 | 15.2 | COEP `credentialless`: Chrome 96, FF 119, no Safari |
| webassembly fixed-width SIMD | 91 | 91 | 89 | 89 | 16.4 | 16.4 | relaxed SIMD: Safari 27.3 beta |
| webassembly threads-and-atomics | 74 | 79 | 79 | 79 | 15.2 | 15.2 | |
| api.MediaSession | 73 | 79 | 82 | 82 (partial) | 15 | 15 | FF Android: "exposes the API, but does not provide a corresponding user-facing media control interface" |
| Navigator.getAutoplayPolicy | no | no | 112 | 112 | no | no | |
| api.MediaSource / ManagedMediaSource | 31 / no | 12 / no | 42 / no | 41 / no | 8 / 17 | 13 (iPad only, partial) / 17.1 | listed for contrast only |

**Secure context.** BCD no longer records secure-context requirements, so these come from the spec IDL:
- WebCodecs ED (19 Nov 2026): `VideoDecoder`, `AudioDecoder`, `VideoEncoder`, `AudioEncoder` and `ImageDecoder` are `[Exposed=(Window,DedicatedWorker), SecureContext]`. `VideoFrame`, `AudioData`, `EncodedVideoChunk` and `EncodedAudioChunk` are not marked SecureContext.
- Web Audio spec: `audioWorklet` and `AudioWorkletNode` are `[SecureContext]`.
- MDN Secure Contexts: `localhost`, `*.localhost` and `127.0.0.0/8` count as potentially trustworthy, so `http://localhost` is a secure context. A LAN IP over plain http is **not**.
- SharedArrayBuffer additionally needs cross-origin isolation (MDN): `Cross-Origin-Opener-Policy: same-origin` plus `Cross-Origin-Embedder-Policy: require-corp` or `credentialless`.

---

## 2. Per-approach fact sheets

### 2.1 JSMpeg (MPEG-1 video + MP2 audio over WebSocket)

- **Pipeline.** ffmpeg encodes `-f mpegts -codec:v mpeg1video -codec:a mp2`. A WebSocket relay forwards binary MPEG-TS. JSMpeg runs its TS demuxer, then MPEG-1/MP2 decoders (WASM by default; JS when `disableWebAssembly`). Video goes to WebGL (three Y/Cb/Cr textures, so YUV-to-RGB happens on the GPU) or Canvas2D. Audio goes to WebAudio `createBufferSource` chunks (source: src/webgl.js, src/webaudio.js).
- **Latency.** The README claims "low latency streaming (~50ms) via WebSockets". That is the README's own claim, not a measurement. The README also says USB webcams add "~180ms" and that adding audio to the TS can add "considerable latency"; its workaround is two ffmpeg instances into one relay.
- **CPU.** Software decode only (WASM/JS), on the **main thread**: `Player.update` runs from `requestAnimationFrame` (src/player.js L115/L196). WebGL does colour conversion. README: "720p at 30fps even on an iPhone 5S"; "720p begins to look okay-ish at 2 Mbits/s"; "1080p at 10mbit/s works just fine" without mobile; recommends "540p (960x540) at 2Mbit/s max".
- **Codecs.** MPEG-TS + MPEG-1 video + MP2 only. "The Video Decoder does not handle B-Frames correctly" (use `-bf 0`), and width must be a multiple of 2. None of these codecs is in the WebCodecs registry, so a browser cannot decode them natively.
- **A/V sync.** Streaming mode: "it immediately decodes everything it has, ignoring video and audio timestamps altogether". Sync relies on frequent interleaving (`-muxdelay`). Audio is dropped once more than `maxAudioLag` (default 0.25 s) is enqueued. Small buffers (512 KB video, 128 KB audio) discard old data. README: "A separate, buffered streaming mode … with exact timing and audio/video sync is conceivable, but currently not implemented." Static-file mode does use audio-master sync: the video decodes while `video.currentTime < audio.currentTime` (player.js `updateForStaticFile`).
- **Browser support.** README: "any modern browser (Chrome, Firefox, Safari, Edge)". It needs only WebSocket, Canvas/WebGL, WebAudio and WASM (optional), which covers Firefox Android and old Safari per the BCD rows above. iOS needs an audio "unlock" by user gesture; the `JSMpeg.VideoElement` wrapper provides it.
- **Limits.**
  - Poor compression efficiency: MPEG-1 needs high bandwidth.
  - No timestamp sync while streaming.
  - Main-thread decode. Because the loop is driven by rAF, which MDN says is "paused in most browsers when running in background tabs", decoding stops in hidden tabs (inferred from the source plus MDN).
  - Unmaintained (see §3).
- **No media element at all?** **Yes.** It creates `<canvas>` (and wrapper `<div>`s); audio goes through `AudioContext`. No `<video>`/`<audio>` in src/.

### 2.2 WebCodecs VideoDecoder (+ AudioDecoder) + canvas

- **Pipeline.** The server sends demuxed encoded access units with timestamps over WS, for example H.264 Annex B, VP8/VP9 or AV1, plus your own framing such as [type|pts|data]. The client wraps them in `EncodedVideoChunk({type, timestamp µs, data})`, calls `VideoDecoder.decode()`, receives a `VideoFrame` in the output callback, and draws it with `drawImage(frame)`, `texImage2D(frame)` or `importExternalTexture` (WebGPU, which BCD lists as having a VideoFrame source). Then it calls `frame.close()`. Audio goes `EncodedAudioChunk` → `AudioDecoder` → `AudioData.copyTo()` → AudioBuffer or AudioWorklet ring buffer. Alternatively, send raw PCM and skip AudioDecoder.
- **Bitstream rules (WebCodecs codec registrations).**
  - AVC: if `description` is present it is an avcC and the bitstream is in "avc" format; if it is absent the stream is "annexb", "commonly used in live-streaming".
  - AAC: no description means ADTS frames.
  - PCM codec strings: `pcm-u8/s16/s24/s32/f32`.
- **Latency.** No authoritative figure was found, so latency is **design-dependent and the figure is unverified**. Components: encoder GOP/B-frames (use no B-frames, zerolatency-style settings), the `optimizeForLatency` hint ("minimize the number of EncodedVideoChunks that have to be decoded before a VideoFrame is output"; the spec notes some bitstreams need a minimum number of inputs anyway), your client jitter buffer, and audio output latency (`outputLatency`).
- **CPU.** Hardware decode where available. `hardwareAcceleration: "no-preference" | "prefer-hardware" | "prefer-software"` are hints that UAs "may ignore". Chromium source has explicit software-only paths: "This configuration is only supported by the software decoder." The spec's best practice is to run real-time VideoFrame processing in a worker.
- **Codecs.**
  - Registry. Video: av01, avc1/avc3, hev1/hvc1, vp8, vp09. Audio: flac, mp3, mp4a.* (AAC), opus, vorbis, ulaw, alaw, pcm-*. There is no MPEG-1 and no MP2.
  - Safari, from WebKit `main` (shipped behaviour may differ):
    - VideoDecoder accepts `vp8`, `avc1.` (not `avc3`), `vp09.` (profile 0 8-bit 4:2:0; profile 2 only behind a WebRTC pref), and `hev1.`/`hvc1.` when `WebCodecsHEVCEnabled`, which defaults to true on Cocoa.
    - It accepts `av01.0` only when `WebCodecsAV1Enabled`. That pref is "preview" and defaults to **false** in WebKit `main` except on GStreamer ports, so shipped Safari AV1 behaviour is unverified.
    - AudioDecoder (Cocoa) maps AAC (mp4a.40.2/.5/.29/.42 …), mp3, opus, alaw, ulaw, flac, vorbis and pcm-*. Opus with more than 2 channels needs a description, or is rejected on OS builds without multichannel Opus.
  - Firefox `main` (WebCodecsUtils.cpp): av01, vp8, vp09, avc1/avc3 and hev1/hvc1 (`dom.media.webcodecs.h265.enabled` is Nightly-only); audio flac, mp3, AAC, vorbis, opus, ulaw, alaw, pcm-u8/s16/s24/s32/f32.
  - Chrome: H.264, HEVC (behind `ENABLE_PLATFORM_HEVC`, with "HEVC decoding is not supported." errors otherwise), VP8, VP9 and AV1 (libgav1) per Chromium `main` video_decoder.cc. The exact Chrome audio list was not enumerated (unverified beyond the registry).
- **A/V sync.** Entirely yours. Every chunk/frame carries a µs `timestamp`. The usual design is an audio-master clock: `AudioContext.currentTime` (or `getOutputTimestamp()` for the context-time ↔ performance.now() mapping) minus `outputLatency`. Present the newest VideoFrame whose timestamp ≤ the audio clock, and close the skipped ones. `outputLatency` exists only from Safari 18.4.
- **Browser support.**
  - Chrome/Edge 94+ (AudioDecoder 94+).
  - Firefox desktop 130+.
  - Firefox Android: **not shipped**. BCD has no decoders; in Firefox `main` `dom.media.webcodecs.enabled` is `@IS_NIGHTLY_BUILD@` on Android. Meta bug 1746557 is still NEW, and its last substantive comment (2025-04-30) says "Android support is all that's left here, which we're working on currently."
  - Safari/iOS VideoDecoder 16.4+ (WebKit 16.4 post: "adds support for the video portion of Web Codecs API"); AudioDecoder **26+** (Safari 26 release notes: "Added support for WebCodec's AudioEncoder and AudioDecoder. (142916087)").
  - Secure context required.
- **Limits.**
  - You write the demux, framing, jitter buffer, clock and renderer yourself.
  - Codec availability varies by device, so use `isConfigSupported()`.
  - Frames must be closed (§4f).
  - Codecs can be **reclaimed**: the UA MAY reclaim an inactive codec (no progress for 10 s) or a background codec (hidden document), but not an active foreground one, and not "An AudioDecoder, when its tab is audibly playing audio". A long pause or a hidden tab can therefore close your VideoDecoder with `QuotaExceededError`, so handle the error callback and reconfigure on resume.
- **No media element at all?** **Yes**, for both video and audio, when audio goes through AudioDecoder or PCM into Web Audio.

### 2.3a Broadway.js (H.264 in JS/asm.js/WASM)

- **Pipeline.** H.264 NAL units are passed to `p.decode(<h264 data>)`. The decoder is Android's H.264 decoder compiled with Emscripten (1.35.12) and runs optionally in a worker (`useWorker`). Output is YUV to WebGL canvas (`webgl: true/"auto"/false`) or 2D canvas. The repo contains `avc.wasm` (133 KB) alongside the asm.js build.
- **Latency.** Unverified; no figure in the README. The README demo "first needs to download the entire video before it can start playing", but the API accepts streamed NALs.
- **CPU.** Software decode only; worker optional.
- **Codecs.** **Video only** (H.264). The README says the decoder "does not support weighted prediction for P-frames and CABAC entropy encoding", so the stream must be encoded with `-coder 0 -bf 0 -wpredp 0`, effectively Constrained Baseline. **No audio decoder**: audio must be a separate Web Audio path.
- **A/V sync.** None built in; you schedule frames yourself.
- **Browser support.** Not documented in the README (unverified). It needs only canvas/WebGL, workers and asm.js/WASM.
- **Limits.**
  - Unmaintained (§3).
  - Baseline-only.
  - Software decode limits resolution and FPS (no numbers verified).
  - No audio.
  - npm `broadway-player` is 0.1.1 from 2016.
- **No media element at all?** **Yes** (canvas only). Audio is your own Web Audio code.

### 2.3b ffmpeg.wasm (@ffmpeg/ffmpeg + @ffmpeg/core / core-mt)

- **Pipeline.** A file/CLI-style API: `ffmpeg.writeFile()` into a virtual FS, then `ffmpeg.exec([...args])`, then `ffmpeg.readFile()`. Work runs in a web worker; core-mt spawns more workers. It is not a streaming decoder object and has no renderer. The official usage examples turn the output into a Blob URL and play it in **`<video ref={videoRef} controls>`**. Element-free use would mean outputting rawvideo/PCM and drawing it yourself (possible in principle; no official example).
- **Latency / CPU.** Software only. The docs benchmark (Chrome 116, i5-1135G7) for `ffmpeg -i input.webm output.mp4` (a transcode, including encode): native 5.2 s, core 128.8 s "(0.04x)", core-mt 60.4 s "(0.08x)". FAQ: mt is "around 2x speed comparing to single thread (but consume a lot more memory and cpu)". The FAQ says RTSP is not supported because "WebAssembly itself lack of features like sockets". "Not suitable for real-time" is **inferred** from these figures and the batch API; the docs do not say it explicitly. Decode-only throughput was not measured (unverified).
- **Codecs.** The full FFmpeg build (n5.1.4 plus libs such as libvpx and vorbis, per the docs overview).
- **Limits.**
  - `ffmpeg-core.wasm` is **32,232,419 bytes** (npm @ffmpeg/core 0.12.10: tarball 20.6 MB, unpacked 64.7 MB including ESM and UMD copies).
  - Multi-thread needs SharedArrayBuffer, hence COOP/COEP cross-origin isolation (usage docs caution).
  - Maximum input file "2 GB, which is a hard limit in WebAssembly".
  - Node support was dropped in 0.12.
- **No media element at all?** Not inherently, because the library does not play anything. The documented path uses `<video>`.

### 2.4 MJPEG / per-frame JPEG/WebP over WebSocket + separate audio into Web Audio

- **Pipeline.** ffmpeg outputs `-f image2pipe -c:v mjpeg` (or WebP). The server frames each image with a timestamp and sends a binary WS message. The client does `createImageBitmap(new Blob([buf],{type:'image/jpeg'}))`, then `drawImage(bitmap)`, then `bitmap.close()`. Audio arrives as a separate WS stream of PCM (or Opus/AAC via AudioDecoder where supported) into an AudioWorklet ring buffer or scheduled AudioBufferSourceNodes. WebCodecs `ImageDecoder` could replace createImageBitmap, but Safari has it only in 27.3 beta.
- **Latency.** Each frame is independent, so there is no GOP or reordering delay. Latency is roughly network plus decode plus your buffer. No authoritative figure was found (unverified).
- **CPU / bandwidth.** Image decode is done by the browser's image decoder; whether that is hardware-accelerated is unverified. Bandwidth is much higher than inter-frame codecs, which is acceptable on localhost. Firefox WebSocket messages are capped at 16 MB (BCD note).
- **Codecs.** JPEG/WebP/PNG (anything `createImageBitmap` decodes) plus PCM. PCM s16 48 kHz stereo is 48000×2×16 = 1.536 Mbit/s (arithmetic).
- **A/V sync.** Trivial to do yourself: per-frame timestamp against the audio clock, the same scheme as 2.2.
- **Browser support.** createImageBitmap Chrome 50, Firefox 42 / FF Android 42, Safari 15; AudioWorklet Safari 14.1 / iOS 14.5. This is the broadest of the custom options, and it includes Firefox Android.
- **Limits.** Bandwidth; no inter-frame compression; you build all the plumbing.
- **No media element at all?** **Yes.**

### 2.5 WebRTC with canvas output

- **Correction to the premise.** `RTCRtpScriptTransform` (W3C webrtc-encoded-transform) gives a worker `RTCEncodedVideoFrame`/`RTCEncodedAudioFrame` objects with `type`, `data: ArrayBuffer` and `getMetadata()`. These are **encoded** frames, not decoded `VideoFrame`s. To draw them you must decode them yourself with WebCodecs `VideoDecoder`/`AudioDecoder`. Only `MediaStreamTrackProcessor` yields decoded `VideoFrame`s from a track.
- **Pipeline.** The server is a WebRTC peer (it needs a WebRTC stack on Node, plus ICE/DTLS/SRTP and signalling). The client receives a track and then takes one of three routes:
  - (a) MSTP on the video track gives a ReadableStream of VideoFrames to draw on canvas.
  - (b) RTCRtpScriptTransform on the receiver gives encoded frames, which go to your VideoDecoder and then canvas.
  - (c) For audio, `createMediaStreamSource(remoteStream)` into Web Audio.
- **Latency.** Built for real-time conferencing with a jitter buffer. No figure was verified in this pass.
- **CPU.** The browser's WebRTC decoder (hardware or software is platform-dependent and unverified), or WebCodecs in route (b).
- **Codecs.** The WebRTC negotiated set (VP8/VP9/H.264/AV1, Opus). Per-browser lists were not verified in this pass.
- **A/V sync.** The browser's WebRTC stack does lip-sync for tracks rendered by its own sinks. Once you pull frames out yourself (MSTP or transforms), sync is your job using frame timestamps or RTP metadata. The details are unverified.
- **Browser support.** RTCPeerConnection is everywhere. MSTP: Chrome 94 (BCD partial, "Exposed on Window instead of DedicatedWorker"), Safari 18 (WebKit `main` IDL `Exposed=DedicatedWorker`; the .cpp throws "Track is not video", so it is **video-only and worker-only**), and **no Firefox**. RTCRtpScriptTransform: Chrome 141, FF 117, Safari 15.4.
- **Limits.** The heaviest server side. Chrome remote audio has a problem without a media element; see 4a.
- **No media element at all?** **Not reliably.**
  - **Chrome: no for audio via Web Audio.** Remote WebRTC audio fed into `createMediaStreamSource` is silent unless the stream is also attached to a (muted) media element (issue 40094084, still Assigned, see 4a).
  - The element-free route on Chrome is RTCRtpScriptTransform, then your own Opus AudioDecoder, then AudioWorklet. Whether encoded audio and video frames reach the transform with no sink attached is **unverified**.
  - Whether remote video reaches Chrome's MSTP with no sink is **unverified**.
  - Firefox: the issue reporter says the Web Audio route works in other browsers (reporter's UA was Firefox 66). That is not independently verified. Video needs RTCRtpScriptTransform plus VideoDecoder because Firefox has no MSTP.
  - Safari: unverified for audio. Video via MSTP in a worker works per the IDL.

---

## 3. Maintenance status (probed 2026-11-29)

| Project | GitHub (archived / pushed_at / last default-branch commit) | Releases / tags | npm |
|---|---|---|---|
| phoboslab/jsmpeg | not archived; pushed 2022-09-20; last commit 924acfbd96 **2022-09-20** "Fix problems with destroying WebGL context; see #407"; 6,499 stars, 190 open issues, MIT | no GitHub releases; tags v0.2, v0.1 only | phoboslab does not publish it. npm `jsmpeg` 1.0.0 (2015-09-01) belongs to lgaticaq/jsmpeg, a different repo. An active wrapper/fork is `@cycjimmy/jsmpeg-player` 7.0.0 (2026-11-01, repo pushed 2026-11-25) |
| mbebenita/Broadway | not archived; pushed 2023-01-22; last commit b8f055f5ad **2022-07-24** (merge PR #240); 2,805 stars, 90 open issues | release 0.1.0 (2015-10-24) | `broadway-player` 0.1.1 (2016-02-13) |
| ffmpegwasm/ffmpeg.wasm | not archived; pushed_at 2026-09-29, but that is from **unmerged work branches** (e.g. `claude/05-ffmpeg-9` "Upgrade to FFmpeg 9.0.2", `claude/06-node`, 2026-09-29); last **main** commit f876f907c7 **2025-09-17** "Update README.md"; 18,001 stars, 459 open issues, MIT; open PRs updated 2026-10/11 | latest releases v12.15 / v12.14 (2025-01-07) | `@ffmpeg/ffmpeg` 0.12.15 (2025-01-07), `@ffmpeg/core` 0.12.10 (2025-01-07), `@ffmpeg/core-mt` 0.12.10 (2025-04-28), `@ffmpeg/util` 0.12.2 (2025-01-07) |

---

## 4. Verified web facts (a)–(f)

**(a) Chrome: remote WebRTC audio through Web Audio without a media element. Verified broken.**
- Chromium issue **40094084** (old crbug 933677): "MediaStream from RTC is silent (in WebAudio, MediaRecorder, etc.) if not attached to a media element". Status **Assigned**, Bug, P2, S4. Opened 2019-02-20; last comment 2024-11-06; "Code Changes: --".
- Chromium dev #5: "It is a known issue that remote streams have to be assigned to a media element so that they play on web audio."
- #27 (2022-12-16) explains the pull model. The workaround is "to set PeerConnection audio stream as a source for a muted audio tag".
- #41 (2023-09-11): "We have some plans for this work, but our resources are limited."
- Six bugs were merged into it, including 952700 (MediaRecorder).
- URL: https://issues.chromium.org/issues/40094084

**(b) WebCodecs codecs in Safari; Firefox Android.**
- Safari 16.4 added "the video portion of Web Codecs API": https://webkit.org/blog/13966/webkit-features-in-safari-16-4/
- Safari 26 notes: "Added support for WebCodec's AudioEncoder and AudioDecoder. (142916087)": https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes
- Codec lists from WebKit `main` (see 2.2):
  - https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/webcodecs/WebCodecsVideoDecoder.cpp
  - https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/audio/cocoa/AudioDecoderCocoa.cpp
  - https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml (HEVC "mature", Cocoa default true; AV1 "preview", default false)
- Firefox Android:
  - BCD 8.1.11 says no for the decoders.
  - `dom.media.webcodecs.enabled` is Nightly-only on Android: https://github.com/mozilla-firefox/firefox/blob/main/modules/libpref/init/StaticPrefList.yaml
  - Meta bug 1746557 is NEW (last change 2026-11-27); the 2025-04-30 comment says "Android support is all that's left here": https://bugzilla.mozilla.org/show_bug.cgi?id=1746557
- Registry: https://w3c.github.io/webcodecs/codec_registry.html

**(c) Autoplay. Canvas+WebAudio does not bypass it.**
- Chrome: "If an AudioContext is created before the document receives a user gesture, it will be created in the "suspended" state" and "you'll have to call resume()": https://developer.chrome.com/blog/autoplay
- Web Audio spec: a UA "may disallow this initial transition, and to allow it only when the AudioContext's relevant global object has sticky activation": https://webaudio.github.io/web-audio-api/
- Safari: BCD AudioContext note, "New audio contexts are suspended until the resume() method is called via user action, such as the click event."
- Firefox `main`: `media.autoplay.default` = 1 ("Blocked"), and `media.autoplay.blocking_policy` = 0 ("sticky activation (default)"). With that policy, `AutoplayPolicy::IsAllowedToPlay(const AudioContext&)` blocks Web Audio unless the site has permission or sticky activation. Source: https://github.com/mozilla-firefox/firefox/blob/main/dom/media/autoplay/AutoplayPolicy.cpp
- MDN's Autoplay guide still documents a `media.autoplay.block-webaudio` pref that no longer appears in Firefox `main` StaticPrefList or all.js, so **MDN is stale on that point**: https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay

**(d) Tab "playing audio" indicator and Media Session for canvas+WebAudio pages.**
- Firefox tab indicator: verified by Firefox's own test `browser_webaudio_audibility_change.js`. The test checks that the "sound indicator should appear when web audio plays audible sound" and that it disappears on suspend, mute and close: https://github.com/mozilla-firefox/firefox/blob/main/browser/components/tabbrowser/test/browser/tabMediaIndicator/browser_webaudio_audibility_change.js
- Chrome tab indicator: **inferred**. `AudioStreamMonitor` "keeps track of the audible state of audio output streams and uses it to maintain a 'was recently audible' binary state for the audio indicators in the tab UI". It is stream-based, not element-based, and an AudioContext renders through an output stream: https://chromium.googlesource.com/chromium/src/+/main/content/browser/media/audio_stream_monitor.h
- Safari tab indicator: **unverified**.
- Media Session for Web Audio-only pages, from W3C mediasession issue #378 (open, 2026-09-24, Mozilla). Cross-browser observations:
  - Chromium activates a media session when the AudioContext is audible and `playbackState` ≠ "none" (handlers are not required), and drops it after ~2 s of silence or on `suspend()`.
  - Safari requires `navigator.audioSession.type` "playback"/"play-and-record" and a running AudioContext. Its platform play/pause suspends or resumes the AudioContext directly.
  - Firefox did not activate it before the fix. Source: https://github.com/w3c/mediasession/issues/378
- Firefox fix: bug 2067534, RESOLVED FIXED, target **163** (current release is 161, so it is not in release yet): https://bugzilla.mozilla.org/show_bug.cgi?id=2067534

**(e) Screen stays awake for `<video>`, not for canvas. Verified for the video side; the canvas side is inferred.**
- Chromium `VideoWakeLock` (on a video element) takes `kPreventDisplaySleep` when the video is playing, has video frames, and the visibility requirements are met: PiP, or a visible page with the video visible and big enough, or audible, or a MediaStream. It also requires no remote playback and a running context: https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/core/html/media/video_wake_lock.h and .cc
- The tab-level audio lock in `MediaWebContentsObserver` is only `kPreventAppSuspension` ("Playing audio"), which prevents system sleep, not display sleep.
- Firefox `HTMLVideoElement::ShouldCreateVideoWakeLock()` creates a "video-playing" screen wake lock only for `HasVideo() && (mSrcStream || HasAudio())`; pref `media.video-wakelock` = true: https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediaelement/HTMLVideoElement.cpp
- WebKit `HTMLMediaElement::shouldDisableSleep()` returns `SleepType::Display` only for a playing VideoAudio element (or a remote MediaStream video): https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLMediaElement.cpp
- Inference: all three engines tie display wake to the media element, so a canvas+WebAudio player gets no display wake lock. Use `navigator.wakeLock.request('screen')` (BCD: Chrome 84, FF 126, Safari 16.4, iOS 18.4 fully). Display wake is the inferred part; the lack of a display lock was not tested on a device.

**(f) Close VideoFrames promptly. Verified (W3C WebCodecs ED, 2026-11-19).**
- "Authors are encouraged to call close() on output VideoFrames immediately when frames are no longer needed. The underlying media resources are owned by the VideoDecoder and failing to release them (or waiting for garbage collection) can cause decoding to stall."
- The privacy section adds: "retaining VideoFrame instances until decoding stalls can reveal hardware or driver buffer pool sizes."
- URL: https://w3c.github.io/webcodecs/
- Separately, Firefox `main` bug 2087195 (ASSIGNED, 2026-11-12) says "WebCodecs decoders and encoders dropped without close() are never collected", so call `decoder.close()` explicitly too.

Extra fact relevant to all canvas approaches: MDN says "requestAnimationFrame() calls are paused in most browsers when running in background tabs or hidden <iframe>s". The video render loop stops in hidden tabs while Web Audio can keep playing: https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame

---

## 5. Recommendation (local demo: Node + ffmpeg → WebSocket → canvas + Web Audio, timestamp sync, play/pause)

- **Main path: WebCodecs `VideoDecoder` for video, raw PCM for audio.**
  - Video: ffmpeg → H.264 Annex B with no B-frames, or VP8/VP9 → timestamped WS frames → decoder in a worker → `drawImage(frame)` then `frame.close()`.
  - Audio: ffmpeg `-f s16le`/`f32le` → WS → AudioWorklet ring buffer. PCM avoids `AudioDecoder`, which needs Safari 26+ and has no Firefox Android support, so audio works from Safari 14.1 and Chrome 66.
  - Sync: use the audio clock as master (`currentTime`/`getOutputTimestamp`, minus `outputLatency` where present).
  - Play/pause: `ctx.suspend()`/`resume()` plus holding frames. Expect possible VideoDecoder reclaim after 10 s of inactivity or in a background tab, so reconfigure from the next keyframe.
- **Fallback where VideoDecoder is missing (Firefox Android).** JPEG frames + `createImageBitmap` over the same timestamped protocol.
- **Not JSMpeg.** It meets "no media element", but its streaming mode "ignor[es] video and audio timestamps" and a buffered sync mode is "not implemented". It also decodes on the main thread and has had no commits since 2022.
- **Not Broadway or ffmpeg.wasm.** Broadway is unmaintained, baseline-only and has no audio. ffmpeg.wasm is a 32 MB batch transcoder whose examples end in `<video>`.
- **Not WebRTC.** It is overkill for a local demo, and on Chrome its audio still needs a muted media element.
- **Must-haves.**
  - Serve from `http://localhost` or the https `.test` host, because WebCodecs and AudioWorklet require a secure context. A LAN IP over http fails.
  - Start the AudioContext on a click.
  - Request a screen wake lock while playing.
  - Avoid SharedArrayBuffer (use the MessagePort to the worklet) unless you set COOP/COEP.
