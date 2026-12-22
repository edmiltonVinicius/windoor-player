// Ponte entre o sistema de comandos do Windoor e o agente de kiosk nativo.
// window.WindoorKiosk é consultado por commands.js para 'restart' e 'update_version'.
// Usa a interface JavaScript do Fully Kiosk Browser (window.fully), que não sofre
// restrições de CORS/mixed-content por rodar dentro do próprio WebView.
// Pré-requisito: Settings → Advanced Web Settings → Enable JavaScript Interface = ON.
(function () {
  'use strict';

  const { logger } = WindoorPlayer;

  /** `false` = não deu para executar. `commands.js` usa isso para responder falha. */
  function fullyRestart() {
    if (typeof window.fully === 'undefined' || typeof window.fully.restartApp !== 'function') {
      logger.warn('Fully JS interface indisponível (Enable JavaScript Interface desativado?)');
      return false;
    }
    logger.info('Reiniciando app via Fully Kiosk JS interface');
    window.fully.restartApp();
    return true;
  }

  /**
   * Diagnóstico do aparelho para o heartbeat (interface JS do Fully, só PLUS).
   *
   * Cada getter é checado antes de chamar e envolvido em try: eles variam por versão do
   * Fully e alguns dependem de permissão do Android. Um getter que não existe ou estoura
   * vira campo ausente — nunca derruba o heartbeat, que é o que mantém o player "online"
   * no painel.
   *
   * `null` quando não há Fully (navegador comum, ou PLUS/interface desligados): aí o
   * heartbeat omite o bloco e o backend preserva o último valor conhecido.
   */
  function deviceInfo() {
    const fully = window.fully;
    if (typeof fully === 'undefined') return null;

    const ler = (metodo) => {
      try {
        return typeof fully[metodo] === 'function' ? fully[metodo]() : undefined;
      } catch (_) {
        return undefined;   // getter existe mas falhou (permissão, versão) — campo ausente
      }
    };

    const bytesLivres = Number(ler('getInternalStorageFreeSpace'));

    const info = {
      fullyVersion: ler('getFullyVersion'),
      androidVersion: ler('getAndroidVersion'),
      webviewVersion: ler('getWebviewVersion'),
      deviceModel: ler('getDeviceModel'),
      networkConnected: ler('isNetworkConnected'),
      wifiSsid: ler('getWifiSsid'),
      wifiSignalLevel: ler('getWifiSignalLevel'),
      batteryLevel: ler('getBatteryLevel'),
      plugged: ler('isPlugged'),
      screenOn: ler('getScreenOn'),
      screenBrightness: ler('getScreenBrightness'),
      // O Fully devolve bytes; MB é o que cabe na tela e no inteiro da coluna.
      storageFreeMb: Number.isFinite(bytesLivres) ? Math.round(bytesLivres / (1024 * 1024)) : undefined,
    };

    // Campo ausente não vai como `undefined`: o backend usa COALESCE e omitir não pode
    // apagar o último valor conhecido.
    const limpo = {};
    Object.keys(info).forEach((chave) => {
      if (info[chave] !== undefined && info[chave] !== null) limpo[chave] = info[chave];
    });
    return Object.keys(limpo).length ? limpo : null;
  }

  window.WindoorKiosk = {
    restart: fullyRestart,
    deviceInfo,
  };
})();
