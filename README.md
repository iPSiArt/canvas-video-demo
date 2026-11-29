# canvas-video-demo

Video naršyklėje be `<video>` ir `<audio>` elementų: serveris su ffmpeg transkoduoja šaltinį ir siunčia
paketus per WebSocket, JavaScript dekoduoja vaizdą per WebCodecs ir piešia kadrus į `<canvas>`, o garsas
groja per Web Audio. Naršyklei tai yra puslapis su animuota drobe ir garso grafu, ne media elementas.

**Vieša statinė versija (telefonui):** https://ipsiart.github.io/canvas-video-demo/ – tas pats grotuvas, tik
iš anksto paruošti H.264 ir garso paketai vietoje serverio (žr. [statinė versija](#3-statinė-versija-be-serverio)).

Dokumente trys dalys: [tyrimas](#1-tyrimas-būdų-palyginimas) (penkių būdų palyginimas ir rekomendacija),
[techninis pavyzdys](#2-techninis-pavyzdys) (Node serveris + klientas, paleidimas, patikra) ir
[statinė versija](#3-statinė-versija-be-serverio) (be serverio, GitHub Pages).

## 1. Tyrimas: būdų palyginimas

Duomenys surinkti 2026-11-29 iš gyvų šaltinių, ne iš atminties:
- naršyklių palaikymas – `@mdn/browser-compat-data` 8.1.11 (išleista 2026-11-26; tuo metu
  naujausios versijos: Chrome/Edge 158, Firefox 161, Safari 27.2);
- kodekų sąrašai ir variklių elgsena – WebKit, Firefox ir Chromium šaltinis (`main` šaka);
- projektų būklė – GitHub ir npm.

Kur faktas ne patikrintas, o išvestas, parašyta „(išvesta)“; kur nepavyko patikrinti – „(nepatikrinta)“.
Žaliavinė faktų lentelė su visomis versijomis ir citatomis: [`docs/research-factsheet.md`](docs/research-factsheet.md).
Atskirai demo veikimas išmatuotas trijuose varikliuose (žr. [patikrą](#patikra)).

### Suvestinė

| | JSMpeg | **WebCodecs + canvas** | Broadway / ffmpeg.wasm | MJPEG kadrai per WS | WebRTC + canvas |
|---|---|---|---|---|---|
| Vaizdo kodekai | tik MPEG-1 (+ MP2 garsas) | H.264, VP8, VP9, AV1, HEVC (pagal naršyklę) | Broadway: tik H.264 Baseline; ffmpeg.wasm: ffmpeg kodekai (išvesta), bet tik paketiniu režimu | JPEG/WebP (atskiri kadrai) | naršyklės WebRTC kodekai (sąrašas nepatikrintas) |
| Dekodavimas | programinis, WASM, pagrindinėje gijoje | aparatinis, kai yra | programinis (WASM / asm.js) | naršyklės paveikslėlių dekoderis | naršyklės WebRTC dekoderis |
| Latencija | README teigia „~50 ms“ (jų teiginys, ne matavimas) | priklauso nuo GOP, B kadrų ir jūsų buferio | Broadway nepatikrinta; ffmpeg.wasm netinka realiam laikui (išvesta) | maža: nėra GOP ir kadrų perrikiavimo (skaičius nepatikrintas) | protokolas skirtas realiam laikui (skaičius nepatikrintas) |
| A/V sinchronizacija | srautiniu režimu laiko žymės ignoruojamos | savo: µs laiko žymės + garso laikrodis | nėra, viską darote patys | savo, paprasta | savo, kai kadrus ištraukiate patys (nepatikrinta) |
| Palaikymas | „bet kuri moderni naršyklė“ (jų teiginys) | Chrome/Edge 94+, Firefox 130+ (stalinis), Safari 16.4+; **Firefox Android – ne** | nedokumentuota; reikia WASM (išvesta) | plačiausias: `createImageBitmap` Chrome 50, Firefox 42, Safari 15 | `MediaStreamTrackProcessor`: Chrome 94 (dalinis), Safari 18 (tik worker, tik vaizdas), Firefox – ne |
| Be media elemento? | **taip** | **taip** | Broadway taip; ffmpeg.wasm pavyzdžiai baigiasi `<video>` | **taip** | **ne visada** (Chrome nuotolinis garsas be media elemento tylus) |
| Projekto būklė | paskutinis commit 2022-09-20 | naršyklių standartas | Broadway paskutinis commit 2022-07-24; ffmpeg.wasm main 2025-09-17 | – | standartas |

### 1.1 JSMpeg (MPEG-1 per WebSocket + WASM dekoderis)

- **Kaip veikia:**
  - ffmpeg išveda `-f mpegts` su `mpeg1video` ir `mp2`;
  - WebSocket relė siunčia srautą;
  - JSMpeg demultipleksuoja ir dekoduoja WASM (yra JS atsarginis variantas);
  - vaizdas piešiamas per WebGL (YCbCr → RGB GPU'e) arba Canvas2D, garsas – `AudioContext`
    `createBufferSource` gabalais.
- **Latencija:** README teigia „~50 ms“ per WebSocket. Tai jų pačių teiginys. Taip pat: USB kamera
  prideda ~180 ms, o garsas TS sraute gali pridėti „considerable latency“ (sprendimas – du ffmpeg procesai).
- **CPU:** programinis dekodavimas pagrindinėje gijoje, `requestAnimationFrame` cikle. Fone esančioje
  kortelėje rAF sustoja, todėl sustoja ir dekodavimas (išvesta).
  - README: 720p30 veikia iPhone 5S, 720p „okay-ish“ prie 2 Mbit/s, kompiuteryje 1080p prie 10 Mbit/s.
  - Rekomenduoja ne daugiau 960×540 ir 2 Mbit/s.
- **Kodekai:** tik MPEG-TS, MPEG-1 video ir MP2. „Does not handle B-Frames correctly“ (`-bf 0`), plotis turi
  būti lyginis. MPEG-1 kokybė tam pačiam bitų srautui gerokai prastesnė nei H.264 (išvesta iš kodekų kartos).
- **A/V sinchronizacija:** srautiniu režimu „immediately decodes everything it has, ignoring video and audio
  timestamps altogether“.
  - Garsas, atsiliekantis daugiau nei 0,25 s, išmetamas.
  - Buferizuotas režimas su tikslia sinchronizacija „is conceivable, but currently not implemented“.
  - Statinio failo režimu vaizdas derinamas prie garso.
- **Palaikymas:** reikia tik WebSocket, canvas/WebGL, Web Audio ir (nebūtinai) WASM, todėl veikia ir ten, kur
  WebCodecs nėra (Firefox Android, senesnė Safari). iOS garsą reikia „atrakinti“ vartotojo gestu.
- **Ribos:** projektas faktiškai nebeprižiūrimas (paskutinis commit 2022-09-20, išleistų versijų nėra; npm
  paketą `jsmpeg` 1.0.0 skelbė kitas autorius). Aktyvi apvalkalo šaka – `@cycjimmy/jsmpeg-player` 7.0.0.
- **Media elementas:** nenaudojamas – tik `<canvas>` ir `AudioContext`.

### 1.2 WebCodecs VideoDecoder + canvas

- **Kaip veikia:**
  - per WebSocket ateina užkoduoti paketai su laiko žymėmis;
  - vaizdas: `EncodedVideoChunk` → `VideoDecoder` → `VideoFrame` → `drawImage` / WebGL `texImage2D` /
    WebGPU → `frame.close()`;
  - garsas: `AudioDecoder` → `AudioData` → Web Audio. Žalią PCM galima groti tiesiai per Web Audio be
    `AudioDecoder`.
- **Bitų srauto taisyklės (kodekų registras):** H.264 su `description` yra avcC formatas, be jo – Annex B.
  AAC be `description` yra ADTS. PCM kodų eilutės: `pcm-u8/s16/s24/s32/f32`.
- **Latencija:** priklauso nuo dizaino, ne nuo API: GOP, B kadrų, `optimizeForLatency` užuominos,
  jūsų buferio ir `outputLatency`. Bendro skaičiaus nėra.
- **CPU:** aparatinis dekodavimas, kai jis yra. `hardwareAcceleration` – tik užuomina, kurią naršyklė
  gali ignoruoti.
- **Kodekai (registras):** vaizdas av01, avc1/avc3, hev1/hvc1, vp8, vp09; garsas flac, mp3, mp4a (AAC),
  opus, vorbis, ulaw, alaw, pcm-*. MPEG-1/MP2 nėra.
  - **Safari** (WebKit `main`): vp8, `avc1.` (ne avc3), VP9 profilis 0, HEVC (Apple platformose įjungta).
    AV1 – tik už „preview“ nustatymo, išjungto pagal nutylėjimą. Garsas: AAC, mp3, opus, flac, vorbis, alaw,
    ulaw, pcm.
  - **Firefox** (`main`): av01, vp8, vp09, avc1/avc3; HEVC tik Nightly.
  - **Chrome:** H.264, VP8, VP9, AV1, HEVC (priklauso nuo platformos).
- **A/V sinchronizacija:** visiškai savo. Kadrai ir garsas turi µs laiko žymes, pagrindinis laikrodis –
  garso kontekstas (`currentTime` / `getOutputTimestamp`), rodomas naujausias kadras, kurio laikas jau atėjo.
- **Palaikymas (BCD):**
  - `VideoDecoder`: Chrome/Edge 94, Firefox 130, Safari ir iOS 16.4. **Firefox Android – ne**: Bugzilla
    1746557 tebėra atvira, 2025-04-30 komentaras – „Android support is all that's left here“.
  - `AudioDecoder`: Safari ir iOS tik nuo **26**.
  - Reikia saugaus konteksto (`[SecureContext]`): https arba `localhost`.
- **Ribos:**
  - Visa santvarka (buferiai, sinchronizacija, pauzė, klaidos) – jūsų kodas.
  - Codec palaikymą reikia tikrinti `isConfigSupported()` kiekviename įrenginyje.
  - `VideoFrame` būtina uždaryti iš karto. Specifikacija: „failing to release them … can cause decoding
    to stall“.
  - Naršyklė gali atlaisvinti („reclaim“) neaktyvų (~10 s be progreso) arba paslėptos kortelės dekoderį.
    Tada ateina `QuotaExceededError` ir dekoderį reikia atkurti nuo raktinio kadro.
- **Media elementas:** nenaudojamas.

### 1.3 Broadway.js ir ffmpeg.wasm

**Broadway.js:**
- **Kaip veikia:** Android H.264 dekoderis, sukompiliuotas Emscripten (asm.js + 133 KB `avc.wasm`).
  YUV kadrai piešiami per WebGL arba 2D canvas, galima worker'yje.
- **Kodekai:** tik vaizdas. README: nepalaiko „weighted prediction for P-frames and CABAC“, todėl
  koduoti reikia su `-coder 0 -bf 0 -wpredp 0` (faktiškai Constrained Baseline).
- **CPU:** tik programinis dekodavimas.
- **Garsas ir A/V sinchronizacija:** garso dekoderio nėra, sinchronizacijos nėra – viską reikia rašyti patiems.
- **Būklė:** paskutinis commit 2022-07-24, vienintelis leidimas 0.1.0 (2015). Latencija ir naršyklių
  palaikymas dokumentacijoje neaprašyti (nepatikrinta).

**ffmpeg.wasm:**
- **Kaip veikia:** paketinis įrankis, ne srautinis grotuvas: `writeFile` → `exec([...])` → `readFile`
  virtualioje failų sistemoje, worker'yje. Oficialūs pavyzdžiai rezultatą rodo per Blob URL `<video>` elemente.
- **CPU (dokumentacijos matavimas, webm → mp4 transkodavimas):** native ffmpeg 5,2 s, `core` 128,8 s (0,04×),
  `core-mt` 60,4 s (0,08×) – t. y. ~12–25 kartus lėčiau nei **native ffmpeg**, programinis, CPU ir atminties
  imlus. Realaus laiko grojimui netinka (išvesta iš šių skaičių ir paketinio API; dokumentacija to tiesiai
  nesako, vien dekodavimo greitis nematuotas).
- **A/V sinchronizacija ir palaikymas:** grojimo ir sinchronizacijos nėra – tai ne grotuvas. Naršyklių
  palaikymas – kur yra WASM ir Web Worker; kelių gijų versijai – `SharedArrayBuffer` (Chrome 68, Firefox 79,
  Safari 15.2) su COOP/COEP.
- **Ribos:** `ffmpeg-core.wasm` – 32,2 MB (@ffmpeg/core 0.12.10). Kelių gijų versijai reikia
  `SharedArrayBuffer`, t. y. COOP/COEP antraščių. Įvesties failai – iki 2 GB. Tinklo lizdų nėra (RTSP
  negalimas).
- **Būklė:** paskutinis `main` commit 2025-09-17, @ffmpeg/ffmpeg 0.12.15 (2025-01-07).

### 1.4 MJPEG / atskiri kadrai per WebSocket + atskiras garsas

- **Kaip veikia:**
  - ffmpeg `-f image2pipe -c:v mjpeg` išveda atskirus JPEG kadrus;
  - kiekvienas kadras siunčiamas kaip WebSocket žinutė su laiko žyme;
  - naršyklė `createImageBitmap(Blob)` → `drawImage` → `bitmap.close()`;
  - garsas atskirai: PCM (arba Opus/AAC per `AudioDecoder`) į Web Audio.
  - WebCodecs `ImageDecoder` būtų alternatyva, bet Safari jį turi tik 27.3 beta.
- **Latencija:** maža – nėra GOP ir kadrų perrikiavimo; lieka tinklas, dekodavimas ir jūsų buferis
  (skaičius nepatikrintas).
- **CPU ir pralaidumas:** ar paveikslėlių dekodavimas aparatinis, nepatikrinta. Pralaidumas didelis (kiekvienas
  kadras – pilnas JPEG), tai gerai lokaliai, blogai per internetą. Firefox WebSocket žinutę riboja 16 MB.
- **A/V sinchronizacija:** paprasta, savo: kiekvienas kadras turi laiko žymę, lyginama su garso laikrodžiu.
- **Palaikymas:** plačiausias iš savadarbių būdų – `createImageBitmap` Chrome 50, Firefox ir Firefox Android
  42, Safari 15. Tinka atsarginiam variantui ten, kur nėra WebCodecs.
- **Media elementas:** nenaudojamas.

### 1.5 WebRTC su canvas

- **Kaip veikia:**
  - Node serveris turi būti pilnas WebRTC dalyvis: ICE/DTLS/SRTP ir signalizacija.
  - Naršyklėje kadrai išimami per `MediaStreamTrackProcessor` (gaunami dekoduoti `VideoFrame`) arba per
    `RTCRtpScriptTransform`.
  - `RTCRtpScriptTransform` duoda **užkoduotus** `RTCEncodedVideoFrame`, ne `VideoFrame`. Juos dar reikia
    dekoduoti per WebCodecs.
- **Palaikymas:**
  - `MediaStreamTrackProcessor`: Chrome 94 (BCD – dalinis: pasiekiamas `Window`, ne worker'yje);
    Safari 18 – tik worker'yje ir tik vaizdui; Firefox – nėra.
  - `RTCRtpScriptTransform`: Chrome 141, Firefox 117, Safari 15.4.
- **Media elementas – patikimai be jo neišeina:**
  - Chrome nuotolinis WebRTC garsas per `createMediaStreamSource` yra tylus, jei srautas nepriskirtas media
    elementui. Klaida [crbug 40094084](https://issues.chromium.org/issues/40094084) (buvusi 933677) atidaryta
    2019 m. ir tebėra neišspręsta. Kūrėjai: „It is a known issue that remote streams have to be assigned to
    a media element“. Apėjimas – nutildytas `<audio>` elementas, t. y. būtent tai, ko norime išvengti.
  - Ar Chrome perduoda nuotolinį vaizdą į `MediaStreamTrackProcessor` be prijungto rodinio, ir ar kadrai
    pasiekia transformaciją be „sink“, nepatikrinta.
- **Latencija:** protokolas sukurtas realiam laikui, todėl tikėtina mažiausia iš visų (išvesta; skaičius
  nepatikrintas). Naršyklės lūpų sinchronizacija taikoma tik jos pačios rodiniams – ištraukus kadrus patiems,
  sinchronizacija vėl jūsų (nepatikrinta).
- **CPU ir kodekai:** dekoduoja naršyklės WebRTC dekoderis (aparatinis ar ne – priklauso nuo naršyklės ir
  kodeko); konkretūs kodekų sąrašai ir aparatinis dekodavimas šiame tyrime nepatikrinti.
- **Kaina:** sudėtingiausia serverio pusė (WebRTC stekas Node'e, TURN už NAT).

### Bendros ribos visiems „canvas + Web Audio“ būdams

- **Autoplay neapeinamas.** `AudioContext`, sukurtas be vartotojo gesto, lieka „suspended“ (Chrome,
  Safari, Firefox `AutoplayPolicy`). Garsui reikia paspaudimo, kaip ir `<video>` su garsu.
- **Naršyklė vis tiek žino, kad groja garsas.** Firefox rodo kortelės garso indikatorių ir Web Audio
  atveju (tai tikrina jų testas). Chrome indikatorius sekamas pagal garso srautus, ne elementus (išvesta iš
  `AudioStreamMonitor`). Safari – nepatikrinta.
- **Media Session (užrakinto ekrano ir klaviatūros mygtukai)** Web Audio puslapiams veikia skirtingai:
  - Chrome aktyvuoja, kai `AudioContext` girdimas.
  - Safari reikia `navigator.audioSession.type = "playback"`.
  - Firefox to dar nedaro (bug 2067534 pataisyta, tikslas – 163 versija; dabartinė – 161).
- **Ekranas gali užmigti.** Visi trys varikliai ekraną budrų laiko tik grojant `<video>` (Chromium
  `VideoWakeLock`, Firefox `HTMLVideoElement`, WebKit `HTMLMediaElement`). Canvas puslapiui reikia
  `navigator.wakeLock.request('screen')`: Chrome 84, Firefox 126, Safari 16.4, iOS 18.4. Demo tai daro.
- **Fono kortelė:** `requestAnimationFrame` paslėptoje kortelėje sustoja, o garsas groja toliau. Grįžus vaizdas
  turi pasivyti, ir dekoderis tuo metu gali būti atlaisvintas.
- **Tai ne apsauga nuo kopijavimo.** Srautas matomas DevTools, kadrai paimami iš canvas. DRM (EME) yra
  media elemento plėtinys (`HTMLMediaElement.setMediaKeys`), todėl šis kelias DRM neturi (išvesta iš EME API
  formos).
- **Prarandama tai, ką `<video>` duoda nemokamai** (išvesta – tai media elemento funkcijos, atskirai
  netikrinta): valdikliai, subtitrai, prieinamumas, PiP, AirPlay ir Chromecast, naršyklės buferizavimas ir
  persukimas.

### Rekomendacija demo'ui

**WebCodecs `VideoDecoder` + canvas, garsas kaip PCM per Web Audio** – šis būdas įgyvendintas 2 dalyje:
- Geriausiai tenkina visus reikalavimus: nėra media elemento, laikas valdomas µs žymėmis,
  dekodavimas aparatinis, H.264 kokybė; demo išmatuotas trijuose varikliuose (Chrome, Firefox ir WebKit
  Playwright buildai, macOS).
- PCM garsas apeina `AudioDecoder`, kurio Safari neturėjo iki 26 versijos, o Firefox Android neturi išvis.
- Pagal tyrimą demo atkuria atlaisvintą dekoderį, pasiveja grįžus į kortelę ir laiko ekraną budrų
  per Wake Lock.

Atmesta:
- **JSMpeg** – be media elemento, bet MPEG-1 kokybė, srautiniu režimu ignoruoja laiko žymes,
  dekoduoja pagrindinėje gijoje, nebeprižiūrimas nuo 2022 m. Tiktų tik tada, kai būtinai reikia senų
  naršyklių ar Firefox Android ir kokybė nesvarbi.
- **Broadway** – nebeprižiūrimas, tik Baseline, be garso.
- **ffmpeg.wasm** – 32 MB paketinis įrankis, ne grotuvas.
- **WebRTC** – per sudėtingas, o Chrome garsui vis tiek reikia media elemento.
- **MJPEG** – geras **atsarginis variantas** Firefox Android ir kitoms naršyklėms be WebCodecs: tas pats
  protokolas, tik vietoje H.264 kadrų JPEG ir `createImageBitmap`.

Kitas žingsnis produkcijai, jei prireiktų:
- `VideoDecoder` perkelti į worker'į, garsą – į `AudioWorklet` ring buferį (kaip siūlo specifikacijos
  gerosios praktikos);
- PCM pakeisti Opus;
- pridėti JPEG atsarginį kelią.

### Šaltiniai

- Naršyklių palaikymas: [@mdn/browser-compat-data 8.1.11](https://www.npmjs.com/package/@mdn/browser-compat-data)
- WebCodecs: [specifikacija](https://w3c.github.io/webcodecs/) (VideoFrame uždarymas, „codec reclamation“),
  [kodekų registras](https://w3c.github.io/webcodecs/codec_registry.html)
- Safari: [16.4 naujovės](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/),
  [26 leidimo pastabos](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes),
  [WebKit WebCodecsVideoDecoder.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/webcodecs/WebCodecsVideoDecoder.cpp)
- Firefox Android WebCodecs: [Bugzilla 1746557](https://bugzilla.mozilla.org/show_bug.cgi?id=1746557)
- Chrome WebRTC garsas per Web Audio: [crbug 40094084](https://issues.chromium.org/issues/40094084)
- Autoplay: [Chrome](https://developer.chrome.com/blog/autoplay),
  [Web Audio spec](https://webaudio.github.io/web-audio-api/),
  [Firefox AutoplayPolicy.cpp](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/autoplay/AutoplayPolicy.cpp)
- Media Session Web Audio puslapiams: [w3c/mediasession#378](https://github.com/w3c/mediasession/issues/378),
  [Bugzilla 2067534](https://bugzilla.mozilla.org/show_bug.cgi?id=2067534)
- Ekrano budrumas: [Chromium video_wake_lock.cc](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/core/html/media/video_wake_lock.cc),
  [Firefox HTMLVideoElement.cpp](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediaelement/HTMLVideoElement.cpp),
  [WebKit HTMLMediaElement.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLMediaElement.cpp)
- Projektai: [phoboslab/jsmpeg](https://github.com/phoboslab/jsmpeg), [mbebenita/Broadway](https://github.com/mbebenita/Broadway),
  [ffmpegwasm/ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm)

## 2. Techninis pavyzdys

### Architektūra

```
 šaltinis (failas / http(s) / rtmp / rtsp URL)
        │
        ▼
 ffmpeg (vienas procesas kiekvienam žiūrovui)
   -c:v libx264 baseline, -bf 0, GOP 2 s, ≤1280 px, 30 fps
   -c:a pcm_s16le 44,1 kHz stereo
   -f flv  → stdout
        │
        ▼
 server.js (Node)
   lib/flv.js: FLV → AVC sekos antraštė (avcC) + H.264 kadrai + PCM paketai su PTS (ms)
   srauto valdymas: siunčia ne daugiau kaip 1,5 s į priekį nuo kliento laikrodžio
        │  WebSocket /stream (dvejetainiai paketai + JSON valdymo žinutės)
        ▼
 public/app.js (naršyklė)
   vaizdas: EncodedVideoChunk → VideoDecoder → VideoFrame → canvas 2D drawImage (rAF ciklas)
   garsas:  Int16 PCM → AudioBuffer → AudioBufferSourceNode, suplanuotas AudioContext laiko ašyje
   laikrodis: AudioContext (getOutputTimestamp – tai, kas girdima dabar)
```

**Kodėl FLV tarp ffmpeg ir serverio.** Vienas ffmpeg procesas išveda ir vaizdą, ir garsą su laiko žymėmis
viename sraute, o FLV išskaidyti paprasčiausia (~100 eilučių, `lib/flv.js`). H.264 FLV'e jau yra AVCC formatu,
o sekos antraštė yra lygiai tas `AVCDecoderConfigurationRecord`, kurio `VideoDecoder.configure()` laukia
lauke `description`. PCM garsas nereikalauja `AudioDecoder`, todėl garso pusė veikia bet kurioje naršyklėje su
Web Audio.

**Protokolas.** Dvejetainis paketas: `[tipas u8][vėliavos u8][PTS float64 ms][duomenys]`, tipai
1 = avcC konfigūracija, 2 = H.264 kadras (vėliava 1 = raktinis), 3 = PCM s16le. JSON žinutės:
`hello`, `info` (`hasAudio`/`hasVideo` iš FLV antraštės), `audio-config`, `eos`, `error`; iš kliento
kas 200 ms `{"type":"clock","t":<ms>}`.

**A/V sinchronizacija.** Pagrindinis laikrodis yra `AudioContext`. Paleidžiant pasirenkamas inkaras
`base`: medijos laikas T groja konteksto laiku `base + T`.
- Garsas planuojamas `AudioBufferSourceNode.start(when)` nuosekliai pagal mėginių skaičių. Paketo laiko
  žymė naudojama tik inkarui ir nutrūkimams aptikti (>40 ms neatitikimas → persiderinama). FLV žymės yra
  milisekundinės, todėl planuojant kiekvieną paketą pagal jo žymę atsirastų mikrospragos ir spragsėjimas.
- Vaizdas: `requestAnimationFrame` cikle piešiamas naujausias kadras, kurio PTS ≤ girdimas laikas
  (`getOutputTimestamp().contextTime`, t. y. įvertinant išvesties vėlavimą). Pavėlavę kadrai uždaromi
  ir išmetami. Kiekvienas `VideoFrame` uždaromas (`close()`), dekoduotų kadrų eilė ribojama (8),
  kitaip aparatinis dekoderis užstringa.
- Pauzė yra `audioCtx.suspend()`: sustoja garsas ir laikrodis, todėl sustoja ir vaizdas. Tęsiant
  (`resume()`) laikrodis tęsiasi nuo tos pačios vietos, šuolio nėra.
- Kai garso rezervas nukrenta žemiau 30 ms (tinklas nespėja), kontekstas sustabdomas iki 300 ms
  rezervo (perbuferizavimas), kad vaizdas ir garsas neišsiskirtų.
- Pasivijimas: jei koduotoje eilėje yra raktinis kadras, kurio laikas jau atėjo (pvz. grįžus į paslėptą
  kortelę, kur `requestAnimationFrame` nebuvo kviečiamas, o garsas grojo), viskas iki jo praleidžiama.
- Dekoderio atkūrimas: naršyklė gali atlaisvinti neaktyvų ar paslėptos kortelės dekoderį
  (`QuotaExceededError`). Klientas laiko paketus nuo paskutinio raktinio kadro (GOP), sukuria naują
  `VideoDecoder` ir paduoda juos iš naujo; jau turėti kadrai išmetami.
- Grojant prašoma `navigator.wakeLock.request('screen')`, kad ekranas neužmigtų (tai `<video>` daro savaime).

**Srauto valdymas.** ffmpeg leidžiamas be `-re`. Serveris skaito ffmpeg stdout tik tol, kol paskutinio
išsiųsto paketo PTS yra ne daugiau kaip `MAX_LEAD_MS` (1500) priekyje kliento laikrodžio arba kol
WebSocket buferis < 4 MB. Kitaip `stdout.pause()`: pipe užsipildo, ffmpeg užsiblokuoja rašydamas ir
nebenaudoja CPU. Todėl pauzė kliente sustabdo ir transkodavimą, o po ilgos pauzės nėra „pasivijimo“ pliūpsnio.
Uždarius WebSocket, ffmpeg stdout uždaromas (EPIPE), siunčiamas SIGTERM, po 2 s – SIGKILL.

**Valdikliai.** Grojimo juosta yra grotuvo konteinerio viduje, todėl lieka matoma ir per visą ekraną:
„Groti / Pauzė“, laikas (dabartinis / visas), progreso juosta ir visas ekranas. Klaviatūra: tarpas – pauzė,
← → – ±5 s, F – visas ekranas, Esc – išeiti. Po pelės ar lietimo paspaudimo mygtukas nelaiko fokuso, o
fokusuoto mygtuko tarpo atleidimas sustabdomas, todėl tarpas visada perjungia lygiai vieną kartą.
- **Progreso juosta** (`public/seekbar.js`): paspaudimas ir tempimas per Pointer Events (pelė ir lietimas,
  `touch-action: none`), tempiant rodoma peržiūros vieta, persukama atleidus; fokusuotai juostai Home/End.
- **Visas ekranas** (`public/fullscreen.js`): kur yra Fullscreen API elementui (kompiuteriai, Android, iPad) –
  `requestFullscreen()` konteineriui, Android papildomai `screen.orientation.lock('landscape')` (geriausiomis
  pastangomis). iPhone Safari elemento fullscreen nepalaiko (BCD: „Only available on iPad, not on iPhone“), o
  orientacijos užrakinimo Safari neturi – ten „pseudo“ režimas: konteineris `position: fixed` per visą langą, o
  telefoną laikant vertikaliai turinys CSS'u pasukamas 90°, kad vaizdas būtų horizontalus (juostos padėtis tada
  skaičiuojama pagal vertikalią ašį). Pasukus patį telefoną horizontaliai, pasukimas nuimamas. Jei natūralus
  fullscreen atmetamas, naudojamas pseudo režimas.

**Persukimas.** Grotuvo pusė abiem transportams vienoda (`seekTo` faile `public/app.js`): sustabdomi visi
suplanuoti garso šaltiniai, uždaromi visi laukiantys kadrai, dekoderis sukuriamas iš naujo (seno dekoderio
išvestis atmetama), laikrodžio inkaras nuimamas. Šaltinis pradeda nuo artimiausio ankstesnio raktinio kadro;
kadrai iki tikslo T dekoduojami, bet nerodomi (kol grojimas neprasidėjo, rodomas naujausias kadras ≤ T; grojimas
pradedamas tik atėjus kadrui po T), o laikrodis inkaruojamas ties T (30 ms atsarga) – todėl garsas ir vaizdas po
persukimo vėl pagal tą pačią laiko ašį. Kol laikrodis nepasiekė T, rodoma vieta lieka T, todėl keli ← → iš eilės
sumuojasi nuo tikslo. Persukus
pauzės metu rodomas tikslo kadras ir lieka pauzė; persukus po pabaigos – grojama. Greiti pakartotiniai persukimai:
galioja paskutinis.
- Serverio režime klientas siunčia `{"type":"seek","t","seq"}`; serveris pritraukia T prie 30 fps tinklelio,
  nutraukia ffmpeg ir paleidžia naują su `-ss` (prieš `-i`), prie išvesties PTS prideda T ir atsako
  `{"type":"seeked","seq","t"}`; iki šios žinutės klientas seno srauto paketus išmeta. Trukmė – `ffprobe`;
  tiesioginiam srautui ir `LOOP=1` persukimo nėra (juosta išjungta).

### Paleidimas (Docker + bendras `.devstack` proxy)

`compose.yaml` jungiasi prie išorinio `devstack_proxy` tinklo: tai bendras lokalus nginx-proxy su mkcert
sertifikatais ir `*.test` DNS (`VIRTUAL_HOST`, `VIRTUAL_PORT`). Be tokios aplinkos naudokite
[paleidimą be Docker](#paleidimas-be-docker-greitam-bandymui). Sertifikatas kuriamas prieš keliant konteinerį:

```bash
mkcert -cert-file <devstack>/certs/canvas-video-demo.test.crt \
       -key-file  <devstack>/certs/canvas-video-demo.test.key \
       'canvas-video-demo.test' '*.canvas-video-demo.test' localhost 127.0.0.1
# tada perkrauti proxy konteinerį
```

Paleidimas:

```bash
docker compose up -d --build
open https://canvas-video-demo.test          # serverio versija
open https://canvas-video-demo.test/static/  # statinė versija (site/), patikrai po poaplankiu
docker compose down                          # sustabdyti
```

Atsidarius puslapį spauskite „Groti“. Naršyklės autoplay politika leidžia paleisti `AudioContext` tik po
vartotojo veiksmo. Pirmą kartą paleidus konteineris sugeneruoja `media/test.mp4` (60 s; testsrc vaizdas su
laikmačiu, 440 Hz tonas). Kiekvienos sekundės pradžioje viršuje mirksi balta juosta ir pasigirsta aukštas
pyptelėjimas: jie turi sutapti.

Kitas šaltinis:

```bash
# failas: įdėkite į ./media (konteineryje tai /app/media)
SRC=/app/media/mano-video.mp4 docker compose up -d
# URL (file: ir kiti vietiniai protokolai URL režime uždrausti). Išbandyta: http:// MP4 ir http:// HLS (m3u8);
# https, rtmp ir rtsp leidžiami, bet nebandyti.
SRC='https://example.com/stream.m3u8' docker compose up -d
# grąžinti testinį failą
docker compose up -d   # SRC tuščias
```

Žurnalai: `docker compose logs -f app`. Būsena: `https://canvas-video-demo.test/healthz`
(aktyvios sesijos, ffmpeg PID, ar srautas stabdomas).

WebCodecs veikia tik saugiame kontekste: `https://canvas-video-demo.test` arba `http://localhost`.
Per paprastą `http://` su kitu hostu `VideoDecoder` naršyklėje neegzistuoja.

### Paleidimas be Docker (greitam bandymui)

Reikia Node ≥ 20 ir ffmpeg su libx264 (`brew install ffmpeg`).

```bash
npm install
npm start                          # http://localhost:8090, testinis failas
npm start -- ~/Movies/klipas.mp4   # arba SRC=... npm start
```

### Konfigūracija (aplinkos kintamieji)

| Kintamasis | Numatyta | Paskirtis |
|---|---|---|
| `SRC` | `media/test.mp4` | Failas arba URL. Taip pat pirmas komandinės eilutės argumentas. |
| `PORT` / `HOST` | `8090` / `127.0.0.1` (Docker: `8080` / `0.0.0.0`) | HTTP + WebSocket adresas |
| `LOOP` | `0` | `1` – failą kartoti be galo (`-stream_loop -1`) |
| `FPS` | `30` | Išvesties kadrų dažnis |
| `MAX_WIDTH` | `1280` | Didžiausias plotis (aukštis pagal proporciją) |
| `VIDEO_BITRATE` | `2500k` | H.264 bitų sparta |
| `MAX_LEAD_MS` | `1500` | Kiek serveris gali būti priekyje kliento laikrodžio |
| `FFMPEG_PROTOCOLS` | `http,https,tcp,tls,crypto,rtmp,rtmps,rtsp,rtp,udp` | Leidžiami ffmpeg protokolai URL šaltiniams |
| `FFMPEG` | `ffmpeg` | ffmpeg kelias |

### Patikra

`npm run verify` (arba `node scripts/verify.mjs http://localhost:8090/`) per `playwright-core` paleidžia
įdiegtą Google Chrome (`channel: 'chrome'`, atskirų Playwright naršyklių atsisiųsti nereikia) ir tikrina:
saugų kontekstą ir `avc1.42c01f` palaikymą; ar kadrai piešiami ir canvas keičiasi (dvi skirtingos ekrano
nuotraukos); ar garsas ne tylus (`AnalyserNode` RMS); vaizdo nuokrypį nuo garso laikrodžio; ar pauzė
užšaldo laikrodį ir serveris sustabdo srautą; ar tęsiant laikrodis nešoka; ar nesukurtas joks
`<video>`/`<audio>` (tikrinamas DOM ir perimami `createElement`/`new Audio`); ar uždarius puslapį serveryje
nelieka sesijos ir ffmpeg. Taip pat: 12 s pauzė, imituotas dekoderio atlaisvinimas
(`window.__demoTest.simulateReclaim()`) ir 4 s sustabdytas atvaizdavimas (`__demoTest.freezeRender()`,
imituoja paslėptą kortelę). Valdikliai: visas ekranas (įjungimas mygtuku, išjungimas klavišu F), persukimas į
40 / 10 / 25,345 / 0 s, paspaudimas juostoje, ← ir →, trys → iš eilės (+15 s), persukimas pauzės metu, penki
persukimai iš eilės (ir ar serveryje po jų lieka lygiai vienas ffmpeg procesas – `/healthz` `ffmpegProcesses`),
prie pat pabaigos ir po jos; tarpas – lygiai vienas perjungimas, taip pat su fokusuotu mygtuku; po kiekvieno
persukimo – sinchronizacija pagal turinį (žr. žemiau).
`VERIFY_TO_END=1` papildomai laukia šaltinio pabaigos. Rezultatai:
`artifacts/verify-report.json` ir ekrano nuotraukos.

Kitoms naršyklėms: `BROWSER=firefox` arba `BROWSER=webkit` (Playwright buildai, įdiegiami
`npx playwright-core install firefox webkit`).

**Rezultatai (2026-11-29, macOS, headless, per `https://canvas-video-demo.test`):**

| Naršyklė | Patikros | Vaizdo nuokrypis nuo garso (vid.) | Išmesta kadrų | Laikrodis | Wake Lock |
|---|---|---|---|---|---|
| Google Chrome 158 | 40/40 | −10,7 ms | 0 | `getOutputTimestamp` | gautas |
| Firefox 159 (Playwright build) | 40/40 | −11,7 ms | 0 | `getOutputTimestamp` | gautas |
| WebKit 27.2 (Playwright build, Safari variklis) | 40/40 | −13,3 ms | 0 | `getOutputTimestamp` | gautas |

(40 patikrų su valdikliais – 2026-11-30; nuokrypio stulpelis – iš grojimo be persukimo. Firefox headless per
visą ekraną keičia lango dydį ir Playwright užstringa spausdamas mygtuką, todėl serverio patikroje visas
ekranas išjungiamas klavišu F; mygtuku abiem kryptimis – `verify-static.mjs`.)

Neigiamas nuokrypis reiškia, kad nupieštas kadras vidutiniškai ~0,4 kadro (33 ms prie 30 fps) senesnis už tai,
kas tuo metu girdima. Tai natūralu, nes kadras rodomas, kai jo laikas jau atėjo. Pauzės metu laikrodis
visose naršyklėse stovėjo (0,0 ms per 2 s), serveris sustabdė srautą (0 KB), o tęsiant laikrodis šuolio
nedarė. Po 12 s pauzės, imituoto dekoderio atlaisvinimo ir 4 s sustabdyto atvaizdavimo (imituojama paslėpta
kortelė, nes headless režime kortelė visada „visible“) vaizdas tęsėsi, o nuokrypis grįžo į kelių ms ribas.
Atskirai patikrinta su `npm start` (be Docker): URL šaltinis (`http://…/mid.mp4`) su pabaigos apdorojimu
(20 s failas, nupiešti 481 kadras, `VERIFY_TO_END=1`), HLS šaltinis (`http://…/index.m3u8`, 3 segmentai),
`LOOP=1` su 3 s failu (laikrodis perėjo 7,8 s, laiko žymės per kilpos ribą tolydžios – 0 persiderinimų),
šaltinis tik su vaizdu ir šaltinis tik su garsu.

**A/V sinchronizacija objektyviai** – `npm run check-sync` prisijungia prie serverio kaip klientas, surenka
8 s siunčiamo srauto, ffmpeg randa kadrus su balta juosta, Goertzel filtras – 1760 Hz pyptelėjimų pradžias PCM
sraute. Rezultatas: 9 sekundės, `garsas − vaizdas` nuo −3,2 iki +1,3 ms (matavimo langas 5 ms, kadras 33 ms).
Klientas abu groja pagal tas pačias PTS, todėl žiūrovo pusėje lieka tik išvesties vėlavimo įvertinimo
(`getOutputTimestamp`) paklaida – ją galima patikrinti tik tikrais garsiakalbiais: juosta ir pyptelėjimas
turi sutapti akiai ir ausiai.

**Sinchronizacija po persukimo – pagal turinį, ne tik pagal laiko žymes** (`scripts/lib-verify.mjs`,
`window.__demoTest.probe()`): po kiekvieno persukimo tikrinama, kad (1) pirmas parodytas kadras ne toliau kaip
vienas kadras nuo tikslo; (2) laikrodis po 2 s yra tikslas + ~2 s; (3) vaizdo nuokrypis nuo garso laikrodžio
< 40 ms; (4) 1760 Hz pyptelėjimas (`AnalyserNode` be glotninimo) prasideda ties sveika sekunde pagal garso
laikrodį (išmatuota +6…+31 ms – analizės lango ir rAF vėlavimas); (5) balta juosta kadre (canvas pikselis) yra
tada ir tik tada, kai kadro PTS mod 1000 < 100. Kadras ties lygiai x,100 s laikomas neapibrėžtu: testsrc
`drawbox enable='lt(mod(t,1),0.1)'` dėl slankiojo kablelio kai kuriose sekundėse jį dar nuspalvina.
WebKit ir Firefox čia yra Playwright buildai, ne Apple Safari ar iOS: tikroje Safari ir mobiliuosiuose
įrenginiuose demo nebandytas.

### Žinomos ribos

- Vienas ffmpeg (libx264 transkodavimas) kiekvienam žiūrovui. Daugeliui žiūrovų reikėtų vieno
  transkoderio ir paketų dalijimo (tiesioginiam srautui) arba iš anksto paruoštų segmentų.
- PCM garsas užima ~1,4 Mbit/s. Tai gerai lokaliai, bet per internetą geriau Opus + `AudioDecoder`
  (arba AAC). Tada garso dekodavimas priklauso nuo naršyklės WebCodecs garso palaikymo.
- Serverio režime persukimas paleidžia naują ffmpeg (~0,3 s iki vaizdo); tiesioginiam srautui ir `LOOP=1`
  persukimo nėra. Statinėje versijoje persukti galima tik į jau atsiųstą vietą – į tolimesnę grotuvas laukia,
  kol atsiųs (HTTP Range nenaudojamas, visas failas ~4,3 MB).
- iPhone pseudo-fullscreen nėra tikras visas ekranas: Safari adreso juosta ir „notch“ zonos lieka, vertikaliai
  laikomame telefone vaizdas pasuktas (telefoną reikia pasukti). Android orientacijos užrakinimas – geriausiomis
  pastangomis (emuliacijoje neįsijungė, tikrame telefone nepatikrinta).
- Emuliacijoje nepatikrinta: tempimas pirštu iPhone (Playwright WebKit neturi lietimo judesio API – patikrinti
  tik bakstelėjimai), tikras iOS adreso juostos ir „notch“ elgesys pseudo-fullscreen režime, garsas per
  garsiakalbius (zondas mato sugeneruotą, ne girdimą garsą).
- Tiesioginiam URL šaltiniui pauzė sustabdo skaitymą. Ilgai pristabdžius, šaltinio serveris gali nutraukti ryšį.
- Firefox Android neturi WebCodecs `VideoDecoder` – ten demo nerodys vaizdo (reikėtų JPEG atsarginio kelio,
  žr. tyrimą). Safari/iOS reikia 16.4+.
- Paslėptoje kortelėje vaizdas sustoja (rAF nekviečiamas), garsas groja; grįžus pasivejama per raktinį kadrą
  (iki 2 s GOP).
- Patikrinta macOS'e su Chrome, Firefox ir WebKit (Playwright) buildais. Tikroje Safari, iOS ir Android
  nebandyta.
- Autentifikacijos nėra: serveris skirtas tik lokaliai (host režime klauso `127.0.0.1`, Docker režime
  pasiekiamas tik per lokalų `.devstack` proxy).

### Failai

| Failas | Paskirtis |
|---|---|
| `server.js` | HTTP + WebSocket serveris, ffmpeg sesijos, srauto valdymas |
| `lib/flv.js` | Srautinis FLV demultiplekseris (H.264 + PCM) |
| `lib/test-media.js` | Testinio failo generavimas (testsrc + sine su pyptelėjimais) |
| `public/app.js` | Klientas: WebCodecs, canvas, Web Audio, A/V sinchronizacija, pauzė, persukimas, klaviatūra |
| `public/seekbar.js`, `public/fullscreen.js` | Progreso juosta (pelė, lietimas) ir visas ekranas (natūralus / iPhone pseudo) |
| `scripts/verify.mjs` | Galinė patikra tikroje Chrome |
| `Dockerfile`, `compose.yaml` | Konteineris ir `.devstack` prijungimas |
| `lib/transcode.js` | Bendri ffmpeg argumentai ir paketų formatas (serveriui ir statinei versijai) |
| `public/static-source.js` | Statinis transportas: paketų failai vietoje WebSocket |
| `scripts/build-static.mjs`, `lib/static-site.js` | Statinės versijos generavimas į `site/` |
| `scripts/verify-static.mjs` | Statinės versijos patikra telefono emuliacijoje |
| `scripts/check-sync.mjs` | Srauto lygio A/V sinchronizacijos matavimas |
| `scripts/lib-verify.mjs` | Bendra persukimo ir sinchronizacijos pagal turinį patikra |
| `.github/workflows/pages.yml` | `site/` diegimas į GitHub Pages iš įkelto commit'o |
| `docs/research-factsheet.md` | Žaliavinė tyrimo faktų lentelė (anglų k.) |

## 3. Statinė versija be serverio

**Vieša nuoroda:** https://ipsiart.github.io/canvas-video-demo/ (diegto commit'o SHA:
[`version.txt`](https://ipsiart.github.io/canvas-video-demo/version.txt)).

Tas pats grotuvas (`public/app.js`, nukopijuotas be pakeitimų) – skiriasi tik transportas. Vietoje WebSocket
`<body data-source="static">` įjungia `public/static-source.js`, kuris:
- parsisiunčia `media/manifest.json`, `media/video.bin` ir `media/audio.bin` srautu (`fetch` + `ReadableStream`),
  todėl grojimas prasideda neparsisiuntus viso failo;
- grotuvui perduoda tuos pačius JSON pranešimus ir tuos pačius dvejetainius paketus, kuriuos siunčia serveris;
- atkartoja serverio srauto valdymą: paketas perduodamas, kai jo PTS ne daugiau kaip 1,5 s priekyje grotuvo
  laikrodžio, todėl pauzė, perbuferizavimas ir A/V sinchronizacija veikia lygiai taip pat.

Turinys – tik sugeneruotas testsrc vaizdas ir sinusas su pyptelėjimais (30 s), perkoduoti tais pačiais ffmpeg
argumentais kaip serveryje (`lib/transcode.js`): H.264 Baseline 1280×720 30 fps ~800 kbit/s ir PCM 22,05 kHz
mono. Iš viso ~4,3 MB (~1,1 Mbit/s). Failo formatas: įrašų seka `[ilgis u32][paketas]`, paketas toks pat kaip
WebSocket žinutė.

Naršyklėje be WebCodecs vietoje grotuvo rodomas aiškus pranešimas (kodėl ir kokios naršyklės tinka),
„Groti“ išjungtas, media failai nesiunčiami. Kiti mobilieji dalykai:
- iOS: `navigator.audioSession.type = 'playback'` (Safari 16.4+) ir užuomina apie tyliojo režimo jungiklį;
- jei sistema pati sustabdo garso kontekstą (programėlės perjungimas, užrakinimas), rodoma pauzė, kitas
  paspaudimas tęsia;
- dekoduotų kadrų skaičius ribojamas kartu su dar neišvestais kadrais (WebKit `decodeQueueSize` nukrenta
  anksčiau, nei kadras išvedamas – be to eilėje kaupėsi iki 21 `VideoFrame`).

**Valdikliai ir persukimas statinėje versijoje** – tie patys kaip serverio režime (žr. 2 dalį: visas ekranas,
progreso juosta, ← → tarpas F). Statinis šaltinis paketų neišmeta, o laiko atmintyje (~4,3 MB), todėl:
- persukus vaizdo kursorius statomas ant paskutinio raktinio kadro ≤ T (GOP 2 s), garso – ant paketo su T;
- srauto ribos atskaitos taškas, kol grotuvas iš naujo nepradėjo, yra T (ne laikrodis);
- jei T dar neatsiųstas, laukiama (būsena „persukama“), kol atsiųs; tada grojama nuo T;
- vaizdo konfigūracija (avcC) perduodama bent kartą net persukus labai anksti.

```bash
npm run build:static     # perkopijuoja grotuvą į site/ (media nekeičiama)
node scripts/build-static.mjs --media   # + iš naujo sugeneruoja media (reikia ffmpeg su libx264)
npm run verify:static    # patikra per https://canvas-video-demo.test/static/ arba nurodytą URL
node scripts/verify-static.mjs https://ipsiart.github.io/canvas-video-demo/
```

**Diegimas:** `site/` generuojamas ir patikrinamas lokaliai, commit'inamas ir push'inamas į `main`. GitHub
Actions (`.github/workflows/pages.yml`) iš to commit'o įkelia `site/` į GitHub Pages ir prideda `version.txt`
su commit SHA. `verify:static` pirmiausia tikrina, ar `site/` sutampa su `public/` (kad nebūtų diegiama
pasenusi kopija). Media failai perkoduojami tik su `--media`: kiekvienas perkodavimas į viešą Git istoriją
pridėtų ~4 MB.

**Patikra viešame URL** (2026-11-30, `VERIFY_TO_END=1 node scripts/verify-static.mjs https://ipsiart.github.io/canvas-video-demo/`,
diegtas commit `9b0f2af`, visi failai baitas į baitą sutampa su lokaliu `site/`): **72/72**.

| Profilis | Variklis | Rezultatas |
|---|---|---|
| Kompiuteris 1280×800 | Google Chrome 158 | visas ekranas (Fullscreen API) įjungtas ir išjungtas; persukimas paspaudimu, tempimu pele, ← →, į 20 / 5 / 12,345 / 0 / 27 s, pauzėje, 5 iš eilės, prie pabaigos ir po jos , trys → iš eilės (+15 s) – visur A/V sinchroniška; tarpas – lygiai vienas perjungimas ir su fokusuotu mygtuku; sugrota iki galo |
| iPhone 15 (393×659, lietimas, iOS UA) | Playwright WebKit 27.2 | pseudo-fullscreen vertikaliai (pasukta 90°, bakstelėjimas juostoje teisingas pagal vertikalią ašį) ir horizontaliai (be pasukimo), pasukus telefoną viso ekrano metu pasukimas nuimamas ir grąžinamas, išjungiamas; persukimas bakstelėjimu ir į 20 / 5 / 12,345 s, pauzėje, 5 iš eilės, prie pabaigos ir po jos; sugrota iki galo |
| Pixel 7 (412×839, lietimas, Android UA) | Google Chrome 158 | visas ekranas (Fullscreen API) įjungtas ir išjungtas; persukimas bakstelėjimu, tempimu pirštu (CDP touch), į 20 / 5 / 12,345 s, pauzėje, 5 iš eilės, prie pabaigos ir po jos; sugrota iki galo |
| Pixel 7 be `VideoDecoder` | Google Chrome 158 | aiškus pranešimas, „Groti“ ir visas ekranas išjungti, media failai nesiunčiami |
| Pixel 7, ~1,6 Mbit/s, 150 ms (CDP) | Google Chrome 158 | startas po ~1 s; persukimas į dar neatsiųstą 26 s – laukė 13 s („persukama“), tada grojo sinchroniškai |
| Pixel 7, ~0,72 Mbit/s – lėčiau už srautą (CDP) | Google Chrome 158 | perbuferizuoja ir tęsia (nuokrypis −9 ms, garso neišmesta); persukimas atgal perbuferizavimo metu – groja nuo tikslo sinchroniškai |

Po kiekvieno persukimo: pirmas kadras ne toliau kaip vienas kadras nuo tikslo, pyptelėjimai prasidėjo ties sveika
sekunde +6…+31 ms (pagal garso laikrodį), baltos juostos neatitikimų 0, vaizdo nuokrypis vid. −3…−15 ms.

Tai emuliacija: telefono ekranas, UA ir lietimas stalinio kompiuterio naršyklės varikliuose. Tikrame telefone
nepatikrinta: iOS tyliojo režimo jungiklis, mobilieji aparatiniai dekoderiai, programėlių perjungimas ir
užrakinimas, tikras mobilusis tinklas. Kai tinklas lėtesnis už srautą, grojimas dažnai trumpam stabteli
(perbuferizuojama iki 300 ms rezervo); didesnis rezervas duotų retesnes, bet ilgesnes pauzes.
