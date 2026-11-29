# canvas-video-demo

Video naršyklėje be `<video>` ir `<audio>` elementų: serveris su ffmpeg transkoduoja šaltinį ir siunčia
paketus per WebSocket, JavaScript dekoduoja vaizdą per WebCodecs ir piešia kadrus į `<canvas>`, o garsas
groja per Web Audio. Naršyklei tai yra puslapis su animuota drobe ir garso grafu, ne media elementas.

Dokumente dvi dalys: [tyrimas](#1-tyrimas-būdų-palyginimas) (penkių būdų palyginimas ir rekomendacija) ir
[techninis pavyzdys](#2-techninis-pavyzdys) (veikiantis Node serveris + klientas, paleidimas, patikra).

<!-- TYRIMAS -->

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

**Srauto valdymas.** ffmpeg leidžiamas be `-re`. Serveris skaito ffmpeg stdout tik tol, kol paskutinio
išsiųsto paketo PTS yra ne daugiau kaip `MAX_LEAD_MS` (1500) priekyje kliento laikrodžio arba kol
WebSocket buferis < 4 MB. Kitaip `stdout.pause()`: pipe užsipildo, ffmpeg užsiblokuoja rašydamas ir
nebenaudoja CPU. Todėl pauzė kliente sustabdo ir transkodavimą, o po ilgos pauzės nėra „pasivijimo“ pliūpsnio.
Uždarius WebSocket, ffmpeg stdout uždaromas (EPIPE), siunčiamas SIGTERM, po 2 s – SIGKILL.

### Paleidimas (pagrindinis būdas: Docker + `.devstack`)

Reikia veikiančio `~/Sites/.devstack` (`cd ~/Sites/.devstack && docker compose up -d`). Sertifikatas jau
sukurtas; naujoje mašinoje jis kuriamas prieš keliant konteinerį:

```bash
mkcert -cert-file ~/Sites/.devstack/certs/canvas-video-demo.test.crt \
       -key-file  ~/Sites/.devstack/certs/canvas-video-demo.test.key \
       'canvas-video-demo.test' '*.canvas-video-demo.test' localhost 127.0.0.1
cd ~/Sites/.devstack && docker compose restart proxy
```

Paleidimas:

```bash
cd ~/Sites/canvas-video-demo
docker compose up -d --build
open https://canvas-video-demo.test
```

Atsidarius puslapį spauskite „Groti“. Naršyklės autoplay politika leidžia paleisti `AudioContext` tik po
vartotojo veiksmo. Pirmą kartą paleidus konteineris sugeneruoja `media/test.mp4` (60 s; testsrc vaizdas su
laikmačiu, 440 Hz tonas). Kiekvienos sekundės pradžioje viršuje mirksi balta juosta ir pasigirsta aukštas
pyptelėjimas: jie turi sutapti.

Kitas šaltinis:

```bash
# failas: įdėkite į ./media (konteineryje tai /app/media)
SRC=/app/media/mano-video.mp4 docker compose up -d
# URL (http/https/rtmp/rtsp; file: ir kiti vietiniai protokolai URL režime uždrausti)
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
nelieka sesijos ir ffmpeg. `VERIFY_TO_END=1` papildomai laukia šaltinio pabaigos. Rezultatai:
`artifacts/verify-report.json` ir ekrano nuotraukos.

Kitoms naršyklėms: `BROWSER=firefox` arba `BROWSER=webkit` (Playwright buildai, įdiegiami
`npx playwright-core install firefox webkit`).

**Rezultatai (2026-11-29, macOS, headless, per `https://canvas-video-demo.test`):**

| Naršyklė | Patikros | Vaizdo nuokrypis nuo garso (vid.) | Išmesta kadrų | Laikrodis |
|---|---|---|---|---|
| Google Chrome 158 | 18/18 | −12,8 ms | 0 | `getOutputTimestamp` |
| Firefox 159 (Playwright build) | 18/18 | −8,0 ms | 0 | `getOutputTimestamp` |
| WebKit 27.2 (Playwright build, Safari variklis) | 18/18 | −14,2 ms | 0 | `getOutputTimestamp` |

Neigiamas nuokrypis reiškia, kad nupieštas kadras vidutiniškai ~0,4 kadro (33 ms prie 30 fps) senesnis už tai,
kas tuo metu girdima. Tai natūralu, nes kadras rodomas, kai jo laikas jau atėjo. Pauzės metu laikrodis
visose naršyklėse stovėjo (0,0 ms per 2 s), serveris sustabdė srautą (0 KB), o tęsiant laikrodis šuolio
nedarė. Atskirai patikrinta su `npm start` (be Docker): URL šaltinis (`http://…/short.mp4`) su pabaigos
apdorojimu (8 s failas, nupiešti visi 240 kadrų), šaltinis tik su vaizdu ir šaltinis tik su garsu.
WebKit ir Firefox čia yra Playwright buildai, ne Apple Safari ar iOS: tikroje Safari ir mobiliuosiuose
įrenginiuose demo nebandytas.

### Žinomos ribos

- Vienas ffmpeg (libx264 transkodavimas) kiekvienam žiūrovui. Daugeliui žiūrovų reikėtų vieno
  transkoderio ir paketų dalijimo (tiesioginiam srautui) arba iš anksto paruoštų segmentų.
- PCM garsas užima ~1,4 Mbit/s. Tai gerai lokaliai, bet per internetą geriau Opus + `AudioDecoder`
  (arba AAC). Tada garso dekodavimas priklauso nuo naršyklės WebCodecs garso palaikymo.
- Nėra persukimo (seek). Jį reikėtų daryti nauju ffmpeg su `-ss` ir nauju inkaru `base`.
- Tiesioginiam URL šaltiniui pauzė sustabdo skaitymą. Ilgai pristabdžius, šaltinio serveris gali nutraukti ryšį.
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
| `public/app.js` | Klientas: WebCodecs, canvas, Web Audio, A/V sinchronizacija, pauzė |
| `scripts/verify.mjs` | Galinė patikra tikroje Chrome |
| `Dockerfile`, `compose.yaml` | Konteineris ir `.devstack` prijungimas |
