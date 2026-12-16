# JPlay

[Español más abajo](#jplay-español)

AirPlay screen mirroring receiver for Windows, by Jonis Apps. Mirror an iPhone or iPad to your PC with no cables and nothing to install on the device: Control Center → **Screen Mirroring** → **JPlay**. H.264 video up to 1440p at 60 fps with GPU decoding (WebCodecs) and the device's sound. Also full screen, PNG screenshots and MP4 recording. Interface in English, Spanish, French, German, Swedish and Russian, following the Windows language.

Free software under GPL-3.0 (see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)). Privacy: [PRIVACY.md](PRIVACY.md).

## Run

Requires Windows 10 1809 or later, Node.js LTS and the Visual Studio Build Tools with C++ (only to compile the native helper).

```powershell
npm ci
npm run build:native
npm start
```

The first time, Windows asks whether to allow JPlay through the firewall: allow it on **private networks**. The PC and the iPhone or iPad must be on the same Wi-Fi network.

## Build

```powershell
npm run icon
npm run pack
npm run dist
```

`pack` creates `dist/win-unpacked/JPlay.exe` and `dist` creates the portable executable. `npm run store` creates the Microsoft Store package (`.appx`); the listings, screenshots and submission guide are in [store/](store/README.md).

## Test without an iPhone

`tests/fake-sender.cjs` simulates a complete AirPlay sender: mDNS discovery, `/info`, pairing (Ed25519/X25519), FairPlay, `SETUP`, H.264 video encrypted with AES-CTR and AAC audio encrypted with AES-CBC over RTP. FairPlay cannot be reproduced, so the app must start with a test key (development only):

```powershell
$env:JPLAY_TEST_FAIRPLAY_KEY = "00112233445566778899aabbccddeeff"; npm start
```

In another terminal, with an H.264 Annex B video (with AUD) and an AAC ADTS audio file:

```powershell
$env:JPLAY_TEST_IP = "192.168.0.100"; node tests/fake-sender.cjs video.h264 audio.aac 10
```

`npm test` checks the binary property lists, the audio container and the translations.

## Architecture

- `electron/airplay/receiver.cjs`: AirPlay RTSP server (port 7000), `/info`, legacy pairing (pair-setup/pair-verify), FairPlay (fp-setup), session keys, TCP mirroring stream (AES-128-CTR, H.264 AVCC), UDP RTP audio (AES-128-CBC) and NTP timing requests.
- `native/jplay-helper.c`: announces `_airplay._tcp` and `_raop._tcp` through the Windows mDNS service (`DnsServiceRegister`, no Bonjour needed) and decrypts the FairPlay key (PlayFair). If the Windows mDNS service fails, `electron/airplay/mdns.cjs` answers on its own.
- `electron/airplay/audio-decoder.cjs`: wraps AAC-ELD, AAC-LC or ALAC frames in a live Matroska stream that FFmpeg decodes to PCM.
- `src/player.js`: decodes video with `VideoDecoder` (hardware accelerated) and plays audio through a low-latency `AudioWorklet` (about 60 ms of buffer).

## Limitations

- Screen mirroring and audio only (classic AirPlay). Sending YouTube or Photos video in "AirPlay video" mode with the screen off is not supported.
- H.265 (4K) is not advertised: the device sends H.264.
- One device at a time; a new device replaces the previous one.
- DRM-protected content (Netflix, Disney+, Apple TV+…) shows black, by Apple's design.
- AirPlay, iPhone and iPad are trademarks of Apple Inc. JPlay is not affiliated with Apple, and an iOS update could change the protocol.

---

# JPlay (Español)

Receptor AirPlay para Windows, de Jonis Apps. Duplica la pantalla de un iPhone o iPad en el ordenador sin cables y sin instalar nada en el dispositivo: Centro de control → **Duplicar pantalla** → **JPlay**. Vídeo H.264 hasta 1440p a 60 fps con decodificación por GPU (WebCodecs) y audio del dispositivo. También permite pantalla completa, capturas PNG y grabación MP4. Interfaz en español, inglés, francés, alemán, sueco y ruso, según el idioma de Windows.

Software libre bajo licencia GPL-3.0 (ver [LICENSE](LICENSE) y [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)). Privacidad: [PRIVACY.md](PRIVACY.md).

## Ejecutar

Requiere Windows 10 1809 o posterior, Node.js LTS y las Build Tools de Visual Studio con C++ (solo para compilar el componente nativo).

```powershell
npm ci
npm run build:native
npm start
```

La primera vez, Windows pregunta si permites JPlay en el firewall: acepta para **redes privadas**. El ordenador y el iPhone o iPad deben estar en la misma red Wi-Fi.

## Construir

```powershell
npm run icon
npm run pack
npm run dist
```

`pack` genera `dist/win-unpacked/JPlay.exe` y `dist` genera el ejecutable portable. `npm run store` genera el paquete de Microsoft Store (`.appx`); las fichas, capturas y la guía de envío están en [store/](store/README.md).

## Probar sin iPhone

`tests/fake-sender.cjs` simula un emisor AirPlay completo: anuncio mDNS, `/info`, emparejamiento (Ed25519/X25519), FairPlay, `SETUP`, vídeo H.264 cifrado con AES-CTR y audio AAC cifrado con AES-CBC por RTP. FairPlay no se puede reproducir, así que la app debe arrancar con una clave de prueba (solo en desarrollo):

```powershell
$env:JPLAY_TEST_FAIRPLAY_KEY = "00112233445566778899aabbccddeeff"; npm start
```

En otra terminal, con un vídeo H.264 Annex B (con AUD) y un audio AAC ADTS:

```powershell
$env:JPLAY_TEST_IP = "192.168.0.100"; node tests/fake-sender.cjs video.h264 audio.aac 10
```

`npm test` comprueba las listas de propiedades binarias, el contenedor de audio y las traducciones.

## Arquitectura

- `electron/airplay/receiver.cjs`: servidor RTSP de AirPlay (puerto 7000), `/info`, emparejamiento heredado (pair-setup/pair-verify), FairPlay (fp-setup), claves de sesión, flujo de duplicación por TCP (AES-128-CTR, H.264 AVCC), audio RTP por UDP (AES-128-CBC) y peticiones de tiempo NTP.
- `native/jplay-helper.c`: anuncia `_airplay._tcp` y `_raop._tcp` con el servicio mDNS de Windows (`DnsServiceRegister`, sin instalar Bonjour) y descifra la clave FairPlay (PlayFair). Si el servicio mDNS de Windows falla, `electron/airplay/mdns.cjs` responde por su cuenta.
- `electron/airplay/audio-decoder.cjs`: empaqueta los fotogramas AAC-ELD, AAC-LC o ALAC en un flujo Matroska en directo y FFmpeg los decodifica a PCM.
- `src/player.js`: decodifica el vídeo con `VideoDecoder` (aceleración por hardware) y reproduce el audio con un `AudioWorklet` de baja latencia (unos 60 ms de búfer).

## Limitaciones

- Solo duplicación de pantalla y audio (AirPlay «clásico»). No se puede enviar vídeo de YouTube o Fotos en modo «AirPlay vídeo» con la pantalla apagada.
- H.265 (4K) no se anuncia: el dispositivo envía H.264.
- Un dispositivo a la vez; si se conecta otro, sustituye al anterior.
- El contenido protegido con DRM (Netflix, Disney+, Apple TV+…) se ve en negro por decisión de Apple.
- AirPlay, iPhone e iPad son marcas de Apple Inc. JPlay no está afiliado a Apple y una actualización de iOS podría cambiar el protocolo.
