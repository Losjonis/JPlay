# JPlay en Microsoft Store (nombre en la tienda: JPlay - Screen Mirroring)

Todo lo necesario para el envío en Partner Center, en el orden en que lo pide.

## Archivos

| Qué | Dónde |
|---|---|
| Paquete | `dist\JPlay <versión>.appx` (se genera con `npm run store`) |
| Fichas en 6 idiomas | `store\listing\es.md`, `en.md`, `fr.md`, `de.md`, `sv.md`, `ru.md` |
| Capturas 1920×1080 por idioma | `store\screenshots\<idioma>\1-inicio.png` … `4-ajustes.png` |
| Logotipos de la tienda | `store\logos\JPlay-300x300.png`, `150x150`, `71x71` |
| Política de privacidad | `store\PRIVACY.md` (hay que publicarla en una URL pública) |

Para regenerarlo todo: `npm run store:logos`, `npm run store:screenshots` y `npm run store`.

## 1. Reservar el nombre

Partner Center → Apps y juegos → Nueva aplicación → reserva **JPlay - Screen Mirroring**. «JPlay» a secas ya estaba ocupado. Dentro de la app sigue llamándose JPlay; el paquete muestra «JPlay - Screen Mirroring» en la tienda y en el menú Inicio, porque tiene que coincidir con el nombre reservado.

Después ve a **Administración de productos → Identidad del producto** y comprueba estos tres valores:

- `Package/Identity/Name`: `npm run store` usa por defecto **JonisApps.JPlay-ScreenMirroring**, siguiendo el patrón de Jonis View (`JonisApps.JonisView`).
- `Package/Identity/Publisher`: `CN=93FF8E65-82B8-4D04-8685-07593E03BFD2`, el mismo editor de Jonis View.
- `Package/Properties/PublisherDisplayName`: **Jonis Apps**.

Si el nombre de identidad que asigna Partner Center no es `JonisApps.JPlay-ScreenMirroring`, genera el paquete así:

```powershell
$env:STORE_IDENTITY_NAME = 'VALOR_EXACTO_DE_PARTNER_CENTER'
npm run store
```

Si no coincide, Partner Center rechaza el paquete al subirlo.

## 2. Precios y disponibilidad

- **Precio:** 1,89 €. Elige el precio base en euros y deja que Partner Center lo convierta para los demás mercados.
- **Antes de cobrar** tienes que completar el perfil fiscal y la cuenta de pagos (Configuración de la cuenta → Perfiles de pago y fiscales). Sin eso Partner Center no deja publicar una app de pago.
- **Prueba gratuita:** 7 días (en Precios y disponibilidad → Prueba gratuita). La tienda muestra el botón «Prueba gratuita» junto al de comprar.
- **Mercados:** todos.
- **Visibilidad:** pública.

## 3. Propiedades

- **Categoría:** Utilidades y herramientas.
- **URL de la política de privacidad** (obligatoria, porque la app usa la red): publica `store\PRIVACY.md`, por ejemplo en el repositorio público de JPlay como hiciste con Jonis View. Antes rellena la fecha y el contacto marcados entre corchetes.
- **Sitio web:** https://jonisapps.com
- **Contacto de soporte:** tu correo o la página de incidencias del repositorio.
- **Requisitos del sistema:** en Mínimo marca Red. En las notas, en inglés:
  > Requires an iPhone or iPad with Screen Mirroring on the same local network as the PC.
- **Declaraciones del producto:** no marques nada especial. La app no accede a datos de otros usuarios ni requiere cuenta.

## 4. Clasificación por edades (cuestionario IARC)

- **Categoría:** Utilidad / Productividad. No es un juego.
- **Violencia, sexo, lenguaje, drogas, juego con dinero:** no.
- **¿Los usuarios pueden comunicarse o compartir contenido entre sí?** No.
- **¿Comparte la ubicación del usuario?** No.
- **¿Compras digitales?** No.
- **¿Acceso sin restricciones a internet, como un navegador?** No.

El resultado esperado es para todas las edades (PEGI 3 / ESRB Everyone).

## 5. Paquetes

Sube `dist\JPlay 0.1.0.appx`. En las familias de dispositivos marca solo **Escritorio** (Windows 10/11, x64).

## 6. Fichas de la tienda (6 idiomas)

Añade los idiomas español, inglés, francés, alemán, sueco y ruso. Partner Center también los detecta del paquete. En cada uno, copia los apartados del archivo de ese idioma:

| Campo de Partner Center | Apartado del archivo |
|---|---|
| Descripción | Descripción |
| Novedades de esta versión | Novedades / What's new… |
| Características del producto | una por línea |
| Capturas de pantalla (Escritorio) | las 4 de `store\screenshots\<idioma>\` en orden, cada una con su texto |
| Logotipos de la tienda (1:1) | `store\logos\JPlay-300x300.png` (y 150 y 71 si los pide) |
| Descripción breve | Descripción breve |
| Términos de búsqueda | los 7 términos |
| Copyright y marcas | Información de copyright y marcas |
| Términos de licencia adicionales | Términos de licencia adicionales |
| Desarrollado por | Jonis Apps |

**Antes de enviar:** en «Términos de licencia adicionales» sustituye `[URL DEL REPOSITORIO PÚBLICO DE JPLAY]` por la dirección real del código fuente. La GPL-3.0 te obliga a ofrecerlo a quien reciba la app.

## 7. Opciones de envío

### Justificación de runFullTrust

Partner Center la pide porque es una app de escritorio. Pega este texto:

> JPlay is an Electron Win32 desktop app. runFullTrust launches its executable, a small native helper that announces the receiver on the local network through the Windows DNS-SD API and handles the connection handshake, and a local FFmpeg process that decodes audio. It listens on the local network for screen mirroring from the user's own iPhone or iPad and shows picture and sound locally. Screenshots and recordings are saved only to a local folder chosen by the user. No data is uploaded to any server.

### Notas para la certificación

Las lee el equipo que revisa la app:

> How to test: JPlay is a screen mirroring receiver for iPhone and iPad. 1) Open JPlay on a PC connected to a local network. When Windows Firewall asks, allow access. 2) On an iPhone or iPad connected to the same Wi-Fi network, open Control Center, tap Screen Mirroring and choose "JPlay <PC name>". 3) The device screen and sound appear in JPlay. Press F for full screen and Esc to exit; the toolbar has screenshot, record, volume and disconnect buttons. Without an Apple device on the same network the app shows its waiting screen with these instructions; this is expected. No account or sign-in is needed.

## Antes de enviarlo

- **El nombre del paquete ha de coincidir:** comprueba que `JonisApps.JPlay-ScreenMirroring` es el que te asigna Partner Center (ver el punto 1).
- **Marcas de Apple:** la ficha nombra AirPlay, iPhone e iPad solo para indicar compatibilidad, con el aviso de que JPlay no tiene relación con Apple. Si certificación lo objeta, quita «AirPlay» del nombre y de los términos de búsqueda; la descripción puede quedarse igual.
- **Paquete sin firmar:** está generado para la tienda y Microsoft lo firma al publicarlo, así que no se puede instalar directamente en tu PC para probarlo. Para probarlo antes, usa la versión portable `dist\JPlay 0.1.0.exe`, que es la misma app.
- **Tráiler:** la tienda solo admite vídeo horizontal. El vídeo de TikTok (`promo\out\JPlay-TikTok.mp4`) es vertical, así que no sirve como tráiler.
