/* Shared API client for the static Pages frontend. No secrets in client code. */
(function () {
  const TOKEN_KEY = "tip-policy-kit-session";
  const config = window.TIP_POLICY_KIT_CONFIG || {};

  function apiBase() {
    return (config.apiBaseUrl || "").replace(/\/+$/, "");
  }

  function getToken() {
    try {
      return window.localStorage.getItem(TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function setToken(token) {
    try {
      if (token) {
        window.localStorage.setItem(TOKEN_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_KEY);
      }
    } catch {
      // Storage may be unavailable (private mode); caller handles 401.
    }
  }

  async function apiFetch(path, options = {}) {
    const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(apiBase() + path, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    if (response.status === 204) return null;

    let data = null;
    try {
      data = await response.json();
    } catch {
      throw new Error("Unexpected response from server");
    }

    if (!response.ok) {
      const error = new Error(data.error || "Request failed");
      error.status = response.status;
      error.code = data.code || "REQUEST_FAILED";
      throw error;
    }
    return data;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showStatus(element, message, kind) {
    if (!element) return;
    element.textContent = message || "";
    if (message && kind) {
      element.setAttribute("data-kind", kind);
    } else {
      element.removeAttribute("data-kind");
    }
  }

  /**
   * PAYMENT_REQUIRED guidance: fetch the public Payment Link and render a
   * checkout button in the status area; fall back to the pricing section.
   */
  async function showPaymentRequired(element) {
    if (!element) return;
    element.textContent = "This workspace feature needs a completed payment. ";
    element.setAttribute("data-kind", "error");
    let href = "index.html#pricing";
    let label = "See pricing";
    try {
      const data = await apiFetch("/api/payments/link");
      if (data && data.url) {
        href = data.url;
        label = "Pay £29 to continue";
      }
    } catch {
      // Payment link unavailable; the pricing fallback below still guides the user.
    }
    const link = document.createElement("a");
    link.href = href;
    link.className = "btn btn-primary btn-compact";
    link.textContent = label;
    element.appendChild(link);
  }

  // TEMPORARY local testing only: with devNoAuth in the local config.js,
  // seed a dummy token so pages treat the visitor as signed in. The Worker
  // accepts it only when DEV_NO_AUTH=true in worker/.dev.vars. Remove both
  // before launch.
  if (config.devNoAuth && !getToken()) {
    setToken("dev-no-auth-token");
  }

  // TEMPORARY testing shortcut: skip the landing/login pages entirely so
  // the dummy signed-in state above lands the tester in the app.
  if (config.devNoAuth) {
    const path = window.location.pathname;
    if (
      path.endsWith("/") ||
      path.endsWith("index.html") ||
      path.endsWith("login.html")
    ) {
      window.location.replace("dashboard.html");
    }
  }

  window.TipPolicyKit = {
    config,
    getToken,
    setToken,
    apiFetch,
    escapeHtml,
    showStatus,
    showPaymentRequired,
  };
})();
