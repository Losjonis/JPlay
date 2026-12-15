# JPlay

Receptor AirPlay para Windows, de Jonis Apps. Duplica la pantalla de un iPhone o iPad en el ordenador sin cables y sin instalar nada en el dispositivo: Centro de control → **Duplicar pantalla** → **JPlay**. Vídeo H.264 hasta 1440p a 60 fps con decodificación por GPU (WebCodecs) y audio del dispositivo. También permite pantalla completa, capturas PNG y grabación MP4. Interfaz en español, inglés, francés, alemán, sueco y ruso, según el idioma de Windows.

Software libre bajo licencia GPL-3.0 (ver [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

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

`pack` genera `dist/win-unpacked/JPlay.exe` y `dist` genera el ejecutable portable.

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

- Solo duplicación de pantalla y audio (AirPlay "clásico"). No se puede enviar vídeo de YouTube o Fotos en modo "AirPlay vídeo" con la pantalla apagada.
- H.265 (4K) no se anuncia: el dispositivo envía H.264.
- Un dispositivo a la vez; si se conecta otro, sustituye al anterior.
- El contenido protegido con DRM (Netflix, Disney+, Apple TV+…) se ve en negro por decisión de Apple.
- AirPlay es una marca de Apple. JPlay no está afiliado a Apple y una actualización de iOS podría cambiar el protocolo.
