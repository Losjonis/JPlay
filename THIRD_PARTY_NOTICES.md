# Avisos de terceros

JPlay es software libre bajo la **GNU General Public License v3.0** (ver `LICENSE`).

## PlayFair (descifrado FairPlay de AirPlay)
`native/playfair/` procede del proyecto PlayFair de EstebanKubata, distribuido con RPiPlay y UxPlay.
Licencia: GNU GPL v3.0 (`native/playfair/LICENSE.md`). Las respuestas fijas del protocolo FairPlay
(`electron/airplay/fairplay.cjs`) proceden de la misma fuente.

## Protocolo AirPlay
La implementación del protocolo de duplicación de pantalla (`electron/airplay/`) es código propio de JPlay,
escrito siguiendo la documentación y el comportamiento de los proyectos de código abierto
[UxPlay](https://github.com/FDH2/UxPlay) (GPL-3.0) y RPiPlay (GPL-3.0).
AirPlay, iPhone e iPad son marcas de Apple Inc. JPlay no está afiliado ni respaldado por Apple.

## FFmpeg
Se incluye `ffmpeg.exe` (paquete `ffmpeg-static`, compilación de gyan.dev), bajo licencia GPL v3.
Código fuente: https://ffmpeg.org. Se usa para decodificar el audio AAC-ELD / ALAC / AAC.

## Electron y Chromium
JPlay usa Electron (licencia MIT) y Chromium (licencias BSD y otras, ver `LICENSES.chromium.html`
junto al ejecutable).
