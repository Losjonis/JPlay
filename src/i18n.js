// Interface language: the first preferred Windows language (es, en, fr, de, sv, ru), English otherwise.
// Spanish strings are the keys.
(function () {
  const K = [
    'Ajustes', 'Ayuda', 'RECEPTOR AIRPLAY', 'Duplica tu', 'o',
    'Sin cables y sin instalar nada en tu dispositivo. Solo tienen que estar en la misma red Wi-Fi.',
    'Abre el Centro de control', 'Desliza desde la esquina superior derecha', 'Toca Duplicar pantalla',
    'El icono de dos rectángulos superpuestos', 'Elige', 'Tu pantalla aparecerá aquí al instante', 'Cambiar nombre',
    'Pantalla del dispositivo en pausa', 'Capturar imagen · P', 'Grabar vídeo · R', 'Silenciar · M', 'Volumen', 'Salir',
    'Cerrar', 'Nombre del receptor', 'Guardar', 'Es el nombre que verás en Duplicar pantalla', 'Calidad de imagen',
    'Se aplica en la próxima conexión', 'Ajustar ventana a la imagen', 'Pantalla completa al conectar', 'Siempre encima',
    'Abrir capturas', 'Volver a anunciar', 'Software libre (GPL-3.0)', 'Pantalla completa · F', 'Desconectar',
    'En el iPhone o iPad abre el Centro de control, toca Duplicar pantalla y elige este ordenador. Para terminar, toca Detener duplicación o pulsa Desconectar.',
    '¿No aparece JPlay?',
    'El ordenador y el dispositivo deben estar en la misma red Wi-Fi (no en la de invitados).',
    'Permite JPlay en el Firewall de Windows para redes privadas. Si la red figura como pública en Windows, cámbiala a privada.',
    'Desactiva las VPN en ambos dispositivos y pulsa Volver a anunciar en Ajustes.',
    'Las apps con contenido protegido (Netflix, Disney+…) se ven en negro: es una restricción de Apple.',
    'Pantalla completa', 'Silenciar', 'Imagen', 'Grabar',
    'Iniciando…', 'Listo · {name}', 'Conectando con {device}…', 'Conectado · {device}', 'Sin red', 'Error al iniciar',
    'Sin conexión', 'Red {ip}', 'Anuncio: servicio mDNS de Windows', 'Anuncio: respondedor integrado',
    'No se pudo anunciar en la red', 'Imagen guardada', 'Mostrar', 'Vídeo guardado', 'Desconectado', 'Nombre guardado',
    'Activar sonido · M', 'Detener grabación · R', 'Salir de pantalla completa · Esc',
    'El puerto de red está ocupado. Cierra otras apps AirPlay y reinicia JPlay.', 'Falta el componente jplay-helper.exe',
    'un dispositivo', 'Este equipo no puede decodificar el vídeo recibido', 'Conecta el ordenador a una red Wi-Fi o por cable',
    'El dispositivo usa un formato no compatible (HEVC)', 'No se pudo grabar',
  ];
  const T = {
    en: [
      'Settings', 'Help', 'AIRPLAY RECEIVER', 'Mirror your', 'or',
      'No cables, nothing to install on your device. They just need to be on the same Wi-Fi network.',
      'Open Control Center', 'Swipe down from the top-right corner', 'Tap Screen Mirroring',
      'The icon with two overlapping rectangles', 'Choose', 'Your screen appears here instantly', 'Rename',
      'Device screen paused', 'Capture image · P', 'Record video · R', 'Mute · M', 'Volume', 'Exit',
      'Close', 'Receiver name', 'Save', 'This is the name shown in Screen Mirroring', 'Image quality',
      'Applies to the next connection', 'Fit window to the picture', 'Full screen on connect', 'Always on top',
      'Open captures', 'Announce again', 'Free software (GPL-3.0)', 'Full screen · F', 'Disconnect',
      'On your iPhone or iPad open Control Center, tap Screen Mirroring and choose this computer. To finish, tap Stop Mirroring or press Disconnect.',
      'JPlay not showing up?',
      'The computer and the device must be on the same Wi-Fi network (not a guest network).',
      'Allow JPlay in Windows Firewall for private networks. If Windows lists the network as public, change it to private.',
      'Turn off VPNs on both devices and press Announce again in Settings.',
      'Apps with protected content (Netflix, Disney+…) appear black: this is an Apple restriction.',
      'Full screen', 'Mute', 'Image', 'Record',
      'Starting…', 'Ready · {name}', 'Connecting to {device}…', 'Connected · {device}', 'No network', 'Failed to start',
      'Not connected', 'Network {ip}', 'Announced via the Windows mDNS service', 'Announced via the built-in responder',
      'Could not announce on the network', 'Image saved', 'Show', 'Video saved', 'Disconnected', 'Name saved',
      'Unmute · M', 'Stop recording · R', 'Exit full screen · Esc',
      'The network port is busy. Close other AirPlay apps and restart JPlay.', 'The jplay-helper.exe component is missing',
      'a device', 'This computer cannot decode the received video', 'Connect the computer to Wi-Fi or a cable',
      'The device uses an unsupported format (HEVC)', 'Could not record',
    ],
    fr: [
      'Réglages', 'Aide', 'RÉCEPTEUR AIRPLAY', 'Recopiez votre', 'ou',
      'Sans câble et sans rien installer sur votre appareil. Ils doivent seulement être sur le même réseau Wi-Fi.',
      'Ouvrez le Centre de contrôle', 'Balayez depuis le coin supérieur droit', 'Touchez Recopie de l’écran',
      'L’icône à deux rectangles superposés', 'Choisissez', 'Votre écran apparaît ici instantanément', 'Renommer',
      'Écran de l’appareil en pause', 'Capturer une image · P', 'Enregistrer une vidéo · R', 'Couper le son · M', 'Volume', 'Quitter',
      'Fermer', 'Nom du récepteur', 'Enregistrer', 'C’est le nom affiché dans Recopie de l’écran', 'Qualité d’image',
      'S’applique à la prochaine connexion', 'Ajuster la fenêtre à l’image', 'Plein écran à la connexion', 'Toujours au premier plan',
      'Ouvrir les captures', 'Annoncer à nouveau', 'Logiciel libre (GPL-3.0)', 'Plein écran · F', 'Déconnecter',
      'Sur l’iPhone ou l’iPad, ouvrez le Centre de contrôle, touchez Recopie de l’écran et choisissez cet ordinateur. Pour finir, touchez Arrêter la recopie ou cliquez sur Déconnecter.',
      'JPlay n’apparaît pas ?',
      'L’ordinateur et l’appareil doivent être sur le même réseau Wi-Fi (pas un réseau invité).',
      'Autorisez JPlay dans le Pare-feu Windows pour les réseaux privés. Si Windows indique un réseau public, passez-le en privé.',
      'Désactivez les VPN sur les deux appareils et cliquez sur Annoncer à nouveau dans les Réglages.',
      'Les apps au contenu protégé (Netflix, Disney+…) s’affichent en noir : c’est une restriction d’Apple.',
      'Plein écran', 'Couper le son', 'Image', 'Enregistrer',
      'Démarrage…', 'Prêt · {name}', 'Connexion à {device}…', 'Connecté · {device}', 'Pas de réseau', 'Échec du démarrage',
      'Non connecté', 'Réseau {ip}', 'Annoncé via le service mDNS de Windows', 'Annoncé via le répondeur intégré',
      'Impossible d’annoncer sur le réseau', 'Image enregistrée', 'Afficher', 'Vidéo enregistrée', 'Déconnecté', 'Nom enregistré',
      'Réactiver le son · M', 'Arrêter l’enregistrement · R', 'Quitter le plein écran · Échap',
      'Le port réseau est occupé. Fermez les autres apps AirPlay et redémarrez JPlay.', 'Le composant jplay-helper.exe est manquant',
      'un appareil', 'Cet ordinateur ne peut pas décoder la vidéo reçue', 'Connectez l’ordinateur au Wi-Fi ou par câble',
      'L’appareil utilise un format non pris en charge (HEVC)', 'Enregistrement impossible',
    ],
    de: [
      'Einstellungen', 'Hilfe', 'AIRPLAY-EMPFÄNGER', 'Spiegle dein', 'oder',
      'Ohne Kabel und ohne Installation auf deinem Gerät. Beide müssen nur im selben WLAN sein.',
      'Öffne das Kontrollzentrum', 'Wische von der oberen rechten Ecke nach unten', 'Tippe auf Bildschirmsynchronisierung',
      'Das Symbol mit zwei überlappenden Rechtecken', 'Wähle', 'Dein Bildschirm erscheint sofort hier', 'Umbenennen',
      'Gerätebildschirm pausiert', 'Bild aufnehmen · P', 'Video aufnehmen · R', 'Stumm · M', 'Lautstärke', 'Beenden',
      'Schließen', 'Name des Empfängers', 'Speichern', 'Dieser Name erscheint in der Bildschirmsynchronisierung', 'Bildqualität',
      'Gilt ab der nächsten Verbindung', 'Fenster an das Bild anpassen', 'Vollbild beim Verbinden', 'Immer im Vordergrund',
      'Aufnahmen öffnen', 'Erneut ankündigen', 'Freie Software (GPL-3.0)', 'Vollbild · F', 'Trennen',
      'Öffne auf dem iPhone oder iPad das Kontrollzentrum, tippe auf Bildschirmsynchronisierung und wähle diesen Computer. Zum Beenden tippe auf Synchronisierung stoppen oder klicke auf Trennen.',
      'JPlay wird nicht angezeigt?',
      'Computer und Gerät müssen im selben WLAN sein (nicht im Gastnetz).',
      'Erlaube JPlay in der Windows-Firewall für private Netzwerke. Ist das Netzwerk in Windows öffentlich, stelle es auf privat.',
      'Schalte VPNs auf beiden Geräten aus und klicke in den Einstellungen auf Erneut ankündigen.',
      'Apps mit geschützten Inhalten (Netflix, Disney+…) erscheinen schwarz: eine Einschränkung von Apple.',
      'Vollbild', 'Stumm', 'Bild', 'Aufnehmen',
      'Wird gestartet…', 'Bereit · {name}', 'Verbinde mit {device}…', 'Verbunden · {device}', 'Kein Netzwerk', 'Start fehlgeschlagen',
      'Nicht verbunden', 'Netzwerk {ip}', 'Angekündigt über den Windows-mDNS-Dienst', 'Angekündigt über den integrierten Responder',
      'Ankündigung im Netzwerk fehlgeschlagen', 'Bild gespeichert', 'Anzeigen', 'Video gespeichert', 'Getrennt', 'Name gespeichert',
      'Ton an · M', 'Aufnahme stoppen · R', 'Vollbild beenden · Esc',
      'Der Netzwerkport ist belegt. Schließe andere AirPlay-Apps und starte JPlay neu.', 'Die Komponente jplay-helper.exe fehlt',
      'ein Gerät', 'Dieser Computer kann das empfangene Video nicht dekodieren', 'Verbinde den Computer mit WLAN oder Kabel',
      'Das Gerät nutzt ein nicht unterstütztes Format (HEVC)', 'Aufnahme nicht möglich',
    ],
    sv: [
      'Inställningar', 'Hjälp', 'AIRPLAY-MOTTAGARE', 'Spegla din', 'eller',
      'Inga kablar och inget att installera på enheten. De behöver bara vara på samma Wi-Fi-nätverk.',
      'Öppna Kontrollcenter', 'Svep nedåt från det övre högra hörnet', 'Tryck på Skärmdubblering',
      'Symbolen med två överlappande rektanglar', 'Välj', 'Din skärm visas här direkt', 'Byt namn',
      'Enhetens skärm är pausad', 'Ta bild · P', 'Spela in video · R', 'Ljud av · M', 'Volym', 'Avsluta',
      'Stäng', 'Mottagarens namn', 'Spara', 'Det här namnet visas i Skärmdubblering', 'Bildkvalitet',
      'Gäller vid nästa anslutning', 'Anpassa fönstret till bilden', 'Helskärm vid anslutning', 'Alltid överst',
      'Öppna inspelningar', 'Annonsera igen', 'Fri programvara (GPL-3.0)', 'Helskärm · F', 'Koppla från',
      'Öppna Kontrollcenter på iPhone eller iPad, tryck på Skärmdubblering och välj den här datorn. Avsluta med Stoppa dubblering eller Koppla från.',
      'Syns inte JPlay?',
      'Datorn och enheten måste vara på samma Wi-Fi-nätverk (inte ett gästnätverk).',
      'Tillåt JPlay i Windows-brandväggen för privata nätverk. Om Windows anger nätverket som offentligt, ändra det till privat.',
      'Stäng av VPN på båda enheterna och tryck på Annonsera igen i Inställningar.',
      'Appar med skyddat innehåll (Netflix, Disney+…) visas svarta: det är en begränsning från Apple.',
      'Helskärm', 'Ljud av', 'Bild', 'Spela in',
      'Startar…', 'Redo · {name}', 'Ansluter till {device}…', 'Ansluten · {device}', 'Inget nätverk', 'Kunde inte starta',
      'Inte ansluten', 'Nätverk {ip}', 'Annonseras via Windows mDNS-tjänst', 'Annonseras via den inbyggda svararen',
      'Kunde inte annonsera i nätverket', 'Bild sparad', 'Visa', 'Video sparad', 'Frånkopplad', 'Namnet sparat',
      'Ljud på · M', 'Stoppa inspelning · R', 'Avsluta helskärm · Esc',
      'Nätverksporten är upptagen. Stäng andra AirPlay-appar och starta om JPlay.', 'Komponenten jplay-helper.exe saknas',
      'en enhet', 'Datorn kan inte avkoda den mottagna videon', 'Anslut datorn till Wi-Fi eller kabel',
      'Enheten använder ett format som inte stöds (HEVC)', 'Det gick inte att spela in',
    ],
    ru: [
      'Настройки', 'Справка', 'ПРИЁМНИК AIRPLAY', 'Транслируйте экран', 'или',
      'Без проводов и без установки приложений на устройство. Достаточно одной сети Wi-Fi.',
      'Откройте Пункт управления', 'Смахните вниз от правого верхнего угла', 'Нажмите «Повтор экрана»',
      'Значок с двумя перекрывающимися прямоугольниками', 'Выберите', 'Экран сразу появится здесь', 'Переименовать',
      'Экран устройства на паузе', 'Снимок · P', 'Запись видео · R', 'Без звука · M', 'Громкость', 'Выйти',
      'Закрыть', 'Имя приёмника', 'Сохранить', 'Это имя отображается в «Повторе экрана»', 'Качество изображения',
      'Применяется при следующем подключении', 'Подогнать окно под изображение', 'Полный экран при подключении', 'Поверх всех окон',
      'Открыть снимки', 'Объявить снова', 'Свободное ПО (GPL-3.0)', 'Полный экран · F', 'Отключить',
      'На iPhone или iPad откройте Пункт управления, нажмите «Повтор экрана» и выберите этот компьютер. Чтобы завершить, нажмите «Остановить повтор» или «Отключить».',
      'JPlay не виден?',
      'Компьютер и устройство должны быть в одной сети Wi-Fi (не гостевой).',
      'Разрешите JPlay в брандмауэре Windows для частных сетей. Если сеть в Windows общедоступная, сделайте её частной.',
      'Отключите VPN на обоих устройствах и нажмите «Объявить снова» в настройках.',
      'Приложения с защищённым контентом (Netflix, Disney+…) отображаются чёрными: это ограничение Apple.',
      'Полный экран', 'Без звука', 'Снимок', 'Запись',
      'Запуск…', 'Готов · {name}', 'Подключение к {device}…', 'Подключено · {device}', 'Нет сети', 'Ошибка запуска',
      'Нет подключения', 'Сеть {ip}', 'Объявлено через службу mDNS Windows', 'Объявлено встроенным ответчиком',
      'Не удалось объявить в сети', 'Снимок сохранён', 'Показать', 'Видео сохранено', 'Отключено', 'Имя сохранено',
      'Включить звук · M', 'Остановить запись · R', 'Выйти из полного экрана · Esc',
      'Сетевой порт занят. Закройте другие приложения AirPlay и перезапустите JPlay.', 'Отсутствует компонент jplay-helper.exe',
      'устройство', 'Компьютер не может декодировать полученное видео', 'Подключите компьютер к Wi-Fi или кабелю',
      'Устройство использует неподдерживаемый формат (HEVC)', 'Не удалось записать',
    ],
  };
  const LANGS = ['es', 'en', 'fr', 'de', 'sv', 'ru'];
  let lang = 'es';
  let dict = {};

  function resolve(choice) {
    const raw = choice && choice !== 'auto' ? choice : ((window.jplay && window.jplay.locale) || navigator.language || 'es');
    const base = String(raw).toLowerCase().split(/[-_]/)[0];
    return LANGS.includes(base) ? base : 'en';
  }
  function setLanguage(choice) {
    lang = resolve(choice);
    dict = {};
    if (lang !== 'es') K.forEach((k, i) => { dict[k] = T[lang][i]; });
    document.documentElement.lang = lang;
    apply();
    return lang;
  }
  function t(key, vars) {
    let s = (lang === 'es' ? key : dict[key]) || key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
    return s;
  }
  function apply(root = document) {
    for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
    for (const el of root.querySelectorAll('[data-i18n-title]')) {
      const v = t(el.dataset.i18nTitle);
      el.title = v;
      el.setAttribute('aria-label', v.replace(/ · .*$/, ''));
    }
  }
  window.JPlayI18n = { t, apply, setLanguage, get lang() { return lang; } };
  setLanguage('auto');
})();
