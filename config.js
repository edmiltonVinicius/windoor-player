window.WindoorPlayer = window.WindoorPlayer || {};

/*
 * URL da API: FIXA no código, única fonte. Antes era resolvida de `?api=` (persistido),
 * `localStorage` e `<meta name="windoor-api-url">` — três lugares para a mesma coisa, e
 * num totem já aberto uma vez o valor salvo mandava mais que o `index.html` publicado,
 * o que fazia um player apontar para a API errada sem nada na tela indicar isso.
 *
 * Para apontar o player para outra API (backend local, mock de `test/mock-server.js`,
 * produção): trocar a constante abaixo. O prefixo de versão faz parte dela.
 */
const WINDOOR_API_URL =  window.location.host === 'app.windoormidias.com.br' ? 'https://windoor-backend-dev.onrender.com/v1' : 'http://localhost:3000/v1';

(function () {
  const KEY = {
    token: 'windoor.deviceToken', player: 'windoor.player',
    newsPosition: 'windoor.newsPosition', blurDisabled: 'windoor.blurDisabled',
  };
  const get = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const del = (k) => { try { localStorage.removeItem(k); } catch (_) {} };

  const params = new URLSearchParams(location.search);
  if (params.get('unpair') === '1') { del(KEY.token); del(KEY.player); }      // recuperação por técnico
  // Totem que já rodou a versão anterior tem a URL antiga salva aqui. Ela não é mais
  // lida; apagar evita alguém depurar um valor fantasma no `localStorage`.
  del('windoor.apiUrl');

  const apiUrl = WINDOOR_API_URL.trim().replace(/\/+$/, '');

  // Mantém a rede de proteção de antes: constante vazia ou malformada (erro de digitação
  // num deploy) cai na tela de configuração em vez de o player tentar buscar em `/v1`
  // relativo à própria origem.o
  let socketUrl = '';
  try { socketUrl = apiUrl ? new URL(apiUrl).origin : ''; } catch (_) { socketUrl = ''; }

  WindoorPlayer.config = {
    API_URL: socketUrl ? apiUrl : '',
    SOCKET_URL: socketUrl,
    PLAYER_VERSION: '2.0.0',
    CONTENT_DURATION_MS: 8000,
    TRANSITION_MS: 1000,
    HEARTBEAT_INTERVAL_MS: 60000,
    REFRESH_INTERVAL_MS: 5 * 60 * 1000,
    // Barra de informações: horário/data alternam a cada 5 s; fuso fixo até existir `unit.timezone`.
    INFO_BAR_CLOCK_TICK_MS: 8000,
    INFO_BAR_TIMEZONE: 'America/Sao_Paulo',
    INFO_BAR_TRANSITION_MS: 300,
    INFO_BAR_QUOTES_REFRESH_MS: 60 * 60 * 1000,
    // Rede de segurança do clima: o servidor busca a cada 30 min e avisa via WebSocket.
    INFO_BAR_WEATHER_REFRESH_MS: 30 * 60 * 1000,
    /*
     * Teto de ampliação da mídia na zona. Conteúdo importado de rede social chega
     * pequeno e muito comprimido (medição de 08/12/2026: imagens a 0,07–0,12 bytes por
     * pixel, vídeos entre 1,2 e 2,7 Mbps — o Instagram não guarda o original, então não
     * há de onde tirar mais bits). Esticar isso até a tela cheia não deixa a imagem só
     * mole: amplia junto os blocos da compressão. Acima deste fator a mídia passa a ser
     * exibida no tamanho que couber no teto, centralizada sobre o fundo escuro.
     * 1 = nunca ampliar; aumentar volta ao comportamento de tela cheia de antes.
     */
    MEDIA_UPSCALE_LIMIT: 1.3,
    /*
     * Fração de frames perdidos no vídeo da frente que condena o fundo desfocado
     * (`verticalBackground: 'blur'`). Era 0,2 e valia só para o item no ar — cada item
     * novo montava o fundo de novo e remedia, então um totem que nunca dá conta ficava
     * repetindo o mesmo tropeço. Hoje a reprovação é definitiva (ver `blurDisabled`) e o
     * limite é mais apertado: 5% de frames perdidos já é engasgo visível na tela.
     */
    BLUR_DROPPED_FRAMES_LIMIT: 0.05,
    // Túnel ngrok (plano grátis) injeta uma página de aviso em requests de navegador; o header a evita.
    // Só entra quando a API aponta para ngrok (desenvolvimento).
    EXTRA_HEADERS: /ngrok/i.test(apiUrl) ? { 'ngrok-skip-browser-warning': 'true' } : {},
    getToken: () => get(KEY.token),
    setToken: (t) => set(KEY.token, t),
    getPlayerInfo: () => { try { return JSON.parse(get(KEY.player) || 'null'); } catch (_) { return null; } },
    setPlayerInfo: (p) => set(KEY.player, JSON.stringify(p)),
    clearIdentity: () => { del(KEY.token); del(KEY.player); },
    // `unit.newsPosition` ("top"|"bottom", seção 9.1 do plano de Notícias): vem embutido
    // em `GET /player/config` (contrato `PUT /units/:id/announcement-settings`), igual
    // às outras configurações de unidade já cacheadas aqui. Quem chama a API decide
    // quando atualizar; este módulo só guarda/lê, no mesmo padrão de `getToken`/`setToken`.
    getNewsPosition: () => { const v = get(KEY.newsPosition); return v === 'top' || v === 'bottom' ? v : null; },
    setNewsPosition: (position) => {
      if (position === 'top' || position === 'bottom') set(KEY.newsPosition, position);
      else del(KEY.newsPosition);
    },
    /*
     * Reprovação definitiva do fundo desfocado NESTE aparelho. Persistida porque a
     * capacidade de decodificar dois vídeos ao mesmo tempo é do hardware, não do
     * conteúdo: uma vez medida, não precisa ser medida de novo a cada reinício. Não é
     * configuração de cliente — a escolha `dark`/`blur` continua vindo do CMS, isto só
     * impede que `blur` seja honrado onde ele estraga o vídeo da frente.
     * Para reavaliar um totem: `localStorage.removeItem('windoor.blurDisabled')`.
     */
    isBlurDisabled: () => get(KEY.blurDisabled) === '1',
    disableBlur: () => set(KEY.blurDisabled, '1'),
  };
})();
