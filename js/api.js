// ===== KESF API CLIENT =====
// Defaults to the local Express backend. Override before this file loads with:
//   window.KESF_API_BASE = 'https://your-api.example.com/api'
// Or at runtime:
//   localStorage.setItem('kesf_api_base', 'http://192.168.1.20:4000/api')

const KESF_API = (() => {
  const TOKEN_KEY = 'kesf_token';

  function defaultBase() {
    const saved = localStorage.getItem('kesf_api_base');
    if (saved) return saved.replace(/\/$/, '');
    if (window.KESF_API_BASE) return window.KESF_API_BASE.replace(/\/$/, '');
    // Production: same origin. Local dev: localhost:4000
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    return isLocal ? 'http://localhost:4000/api' : '/api';
  }

  let baseUrl = defaultBase();

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  async function request(path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      body: options.body && typeof options.body !== 'string'
        ? JSON.stringify(options.body)
        : options.body,
    });

    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json() : {};
    if (!res.ok) {
      const err = new Error(data.error || `API request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function setBaseUrl(nextBaseUrl) {
    baseUrl = nextBaseUrl.replace(/\/$/, '');
    localStorage.setItem('kesf_api_base', baseUrl);
  }

  return { request, getToken, setToken, getBaseUrl: () => baseUrl, setBaseUrl };
})();
