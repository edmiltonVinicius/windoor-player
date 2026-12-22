window.WindoorPlayer = window.WindoorPlayer || {};

WindoorPlayer.commands = (function () {
  function isSafeUrl(url) {
    try { const parsed = new URL(url); return parsed.protocol === 'http:' || parsed.protocol === 'https:'; }
    catch (_) { return false; }
  }

  function execute(cmd, socket) {
    const { logger } = WindoorPlayer;
    const ack = (status, result) => {
      try {
        const body = { id: cmd && cmd.id, status };
        if (result) body.result = result;
        socket.emit('command:ack', body);
      } catch (_) {}
    };
    if (!cmd || !cmd.type) { ack('failed'); return; }

    logger.info('Comando remoto recebido', { id: cmd.id, type: cmd.type });

    switch (cmd.type) {
      case 'reload':
        ack('acknowledged');
        setTimeout(() => location.reload(), 200);
        break;

      case 'change_url': {
        const url = cmd.payload && cmd.payload.url;
        if (!isSafeUrl(url)) {   // rejeita javascript:, data:, etc.
          logger.warn('Comando change_url com URL inválida', { id: cmd.id });
          ack('failed');
          return;
        }
        ack('acknowledged');
        setTimeout(() => { location.href = url; }, 200);
        break;
      }

      case 'logout':
        // CMS forçou o despareamento (ex.: suporte precisa reparear a tela). O token já foi
        // invalidado no servidor; aqui só limpamos a identidade local e voltamos ao pareamento.
        ack('acknowledged');
        logger.info('Comando de logout remoto: voltando à tela de pareamento', { id: cmd.id });
        setTimeout(() => {
          WindoorPlayer.config.clearIdentity();
          location.reload();
        }, 200);
        break;

      // "Capturar tela agora" do painel. Ao contrário dos demais, o ack só pode sair
      // DEPOIS da captura, carregando o `screenshotId` — é com ele que o painel fecha o
      // ciclo e mostra a imagem. Por isso não cai no `default`, que confirma na hora.
      case 'screenshot': {
        const { capture } = WindoorPlayer;
        if (!capture) { logger.warn('Comando screenshot sem módulo de captura', { id: cmd.id }); ack('failed'); return; }
        capture.capture('on_demand', { commandId: cmd.id, awaitUpload: true })
          .then((screenshotId) => {
            if (!screenshotId) {
              logger.warn('Captura sob demanda não gerou evidência', { id: cmd.id });
              ack('failed');
              return;
            }
            logger.info('Captura sob demanda concluída', { id: cmd.id, screenshotId });
            ack('acknowledged', { screenshotId });
          })
          .catch((error) => {
            logger.error('Captura sob demanda falhou', { id: cmd.id, error: error.message });
            ack('failed');
          });
        break;
      }

      /*
       * "Atualizar versão" no navegador = buscar o app publicado de novo.
       *
       * Antes este caso caía no `default`: sem `window.WindoorKiosk` (o Fully não expõe
       * nada disso), ele só logava "repassado ao agente de kiosk" e respondia
       * `acknowledged` — o painel confirmava com sucesso e **nada acontecia**. Era o
       * único jeito de saber se o totem pegou um deploy, e não funcionava.
       *
       * Agora limpa o cache do app e recarrega. O cache de MÍDIA fica: as URLs de mídia
       * são imutáveis (a key do upload nunca se repete), então não há versão velha para
       * descartar — e apagá-lo obrigaria o totem a rebaixar todos os vídeos.
       *
       * Apaga por exclusão em vez de pelo nome do shell (`windoor-shell-v5`): assim o
       * comando continua valendo quando esse nome mudar de versão.
       *
       * Se um dia existir um agente de kiosk nativo (`window.WindoorKiosk`), ele tem
       * precedência — é quem sabe atualizar o app de verdade no Linux kiosk.
       */
      case 'update_version': {
        if (typeof window.WindoorKiosk !== 'undefined' && typeof window.WindoorKiosk.update_version === 'function') {
          try { window.WindoorKiosk.update_version(cmd.payload || {}); ack('acknowledged'); }
          catch (error) { logger.error('Agente de kiosk falhou ao atualizar', { error: error.message }); ack('failed'); }
          return;
        }

        // Confirma ANTES de recarregar: depois do reload não há socket para responder.
        ack('acknowledged');
        void (async () => {
          try {
            const manter = WindoorPlayer.cache.MEDIA_CACHE;
            const nomes = typeof caches !== 'undefined' ? await caches.keys() : [];
            const apagados = nomes.filter((nome) => nome !== manter);
            await Promise.all(apagados.map((nome) => caches.delete(nome)));

            const registro = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
            if (registro) await registro.update();

            /*
             * O Cache Storage acima é o do service worker. A WebView tem um cache HTTP
             * próprio, que ele não alcança — e é onde um `index.html` velho pode ficar
             * preso. `clearCache()` do Fully limpa esse. Opcional de propósito: em
             * navegador comum não existe e a limpeza acima já resolve.
             */
            const cacheNativoLimpo = typeof window.fully !== 'undefined' && typeof window.fully.clearCache === 'function';
            if (cacheNativoLimpo) {
              try { window.fully.clearCache(); } catch (error) { logger.warn('Fully clearCache falhou', { error: error.message }); }
            }

            logger.info('Cache do app limpo; recarregando', { apagados, mantido: manter, cacheNativoLimpo });
          } catch (error) {
            // Não impede o reload: mesmo sem limpar, o service worker é network-first.
            logger.warn('Falha ao limpar o cache do app', { error: error.message });
          } finally {
            setTimeout(() => location.reload(), 200);
          }
        })();
        break;
      }

      // 'restart' (reiniciar o dispositivo) não existe no navegador: quem executa é o
      // agente de kiosk nativo (systemd, Fully Kiosk) exposto como window.WindoorKiosk.
      case 'restart':
      default:
        if (typeof window.WindoorKiosk !== 'undefined' && typeof window.WindoorKiosk[cmd.type] === 'function') {
          try {
            // `false` = o agente existe mas não conseguiu executar (ex.: interface JS do
            // Fully desligada). Confirmar sucesso aí é mentir para quem clicou no painel.
            const executou = window.WindoorKiosk[cmd.type](cmd.payload || {});
            ack(executou === false ? 'failed' : 'acknowledged');
          } catch (error) {
            logger.error('Agente de kiosk falhou ao executar comando', { type: cmd.type, error: error.message });
            ack('failed');
          }
        } else {
          /*
           * Sem agente nativo não há o que executar. Antes respondia `acknowledged`: o
           * painel mostrava "Confirmado" para um comando que simplesmente não aconteceu,
           * e no histórico ficava registrado como sucesso.
           */
          logger.warn('Comando sem agente de kiosk para executar', { id: cmd.id, type: cmd.type });
          ack('failed');
        }
    }
  }

  function start(socket) {
    socket.on('command', (cmd) => execute(cmd, socket));
  }

  return { start, execute, isSafeUrl };
})();
