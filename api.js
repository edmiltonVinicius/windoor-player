window.WindoorPlayer = window.WindoorPlayer || {};

// Único ponto de acesso à rede: monta a URL, injeta Authorization/EXTRA_HEADERS,
// desembrulha o envelope { success, data, errors, meta } e sinaliza 401/403 por
// eventos de janela (windoor:unauthorized / windoor:inactive).
WindoorPlayer.api = (function () {
  // Marca de "a rede está de pé": usada pela checagem de conectividade do item `embed`
  // (documento de Redes sociais §6.3) em vez de `navigator.onLine`, que não é confiável.
  let lastSuccessAt = 0;

  class ApiError extends Error {
    constructor(status, errors, traceId) {
      super((errors && errors[0] && errors[0].message) || 'Falha na requisição');
      this.name = 'ApiError';
      this.status = status;
      this.errors = errors || [];
      this.code = this.errors[0] && this.errors[0].code;
      this.traceId = traceId;
    }
  }

  async function request(method, path, body, opts) {
    opts = opts || {};
    const { API_URL, EXTRA_HEADERS, getToken } = WindoorPlayer.config;
    const headers = Object.assign({ Accept: 'application/json' }, EXTRA_HEADERS);
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = opts.auth === false ? null : getToken();
    if (token) headers.Authorization = 'Bearer ' + token;

    /*
     * `base` permite sair do prefixo de versão sem duplicar o cliente HTTP: `/health`
     * mora na raiz do backend (`main.ts` exclui a rota do `setGlobalPrefix('v1')`),
     * então quem a chama passa `base: SOCKET_URL`.
     */
    const base = opts.base !== undefined ? opts.base : API_URL;

    /*
     * `timeout` era aceito como opção e silenciosamente ignorado: num totem com a rede
     * pendurada o `fetch` ficava preso por minutos, e a checagem de conectividade do
     * pareamento nunca concluía. `AbortController` em vez de `AbortSignal.timeout`
     * porque a WebView dos TV box é antiga (medimos 83 em campo; `timeout` pede 103).
     */
    const controller = opts.timeout ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), opts.timeout) : null;

    let res;
    try {
      res = await fetch(base + path, {
        method, headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        keepalive: !!opts.keepalive,
        signal: controller ? controller.signal : undefined,
      });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    if (res.status === 204) return undefined;

    let json = null;
    try { json = await res.json(); } catch (_) { /* corpo vazio ou não-JSON */ }

    if (!res.ok || (json && json.success === false)) {
      const err = new ApiError(res.status, json && json.errors, json && json.meta && json.meta.traceId);
      if (opts.auth !== false) {
        if (res.status === 401) window.dispatchEvent(new CustomEvent('windoor:unauthorized', { detail: err }));
        if (res.status === 403 && err.code === 'PLAYER_INACTIVE') window.dispatchEvent(new CustomEvent('windoor:inactive', { detail: err }));
      }
      throw err;
    }
    lastSuccessAt = Date.now();
    return json ? json.data : undefined;
  }

  return {
    ApiError,
    request,
    get: (path, opts) => request('GET', path, undefined, opts),
    post: (path, body, opts) => request('POST', path, body, opts),
    getLastSuccessAt: () => lastSuccessAt,
  };
})();
