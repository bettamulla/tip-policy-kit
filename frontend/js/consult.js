(function () {
  const { apiFetch, config, escapeHtml, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");
  const form = document.getElementById("consult-form");
  const submitButton = document.getElementById("submit-button");
  const closedMessage = document.getElementById("closed-message");
  const widgetSlot = document.getElementById("turnstile-widget");
  const hint = document.getElementById("turnstile-hint");

  const consultationId = new URLSearchParams(window.location.search).get("id") || "";
  let turnstileToken = "";
  let isOpen = false;

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  /**
   * Per-browser random token (stored locally, per consultation) used only to
   * stop the same browser submitting twice. Distinct devices on shared
   * Wi-Fi each get their own token, so co-workers are never blocked by IP.
   */
  function respondentToken() {
    const key = `vailmoot_respondent_${consultationId}`;
    try {
      let token = window.localStorage.getItem(key);
      if (!token) {
        token = crypto.randomUUID();
        window.localStorage.setItem(key, token);
      }
      return token;
    } catch {
      return crypto.randomUUID();
    }
  }

  function renderInfo(info) {
    document.getElementById("consult-title").textContent = info.title;
    const metaParts = [];
    if (info.business_name) metaParts.push(info.business_name);
    if (info.closes_at) metaParts.push(`Responses close ${formatDate(info.closes_at)}`);
    document.getElementById("consult-meta").textContent = metaParts.join(". ");
    if (info.description) {
      document.getElementById("consult-description").innerHTML = `<p>${escapeHtml(info.description)}</p>`;
    }
    const outcomesBlock = document.getElementById("consult-outcomes");
    const outcomesList = document.getElementById("consult-outcomes-list");
    if (Array.isArray(info.theme_outcomes) && info.theme_outcomes.length > 0) {
      outcomesList.innerHTML = info.theme_outcomes
        .map((o) => `<li><strong>${escapeHtml(o.label)}:</strong> ${escapeHtml(o.response_text)}</li>`)
        .join("");
      outcomesBlock.hidden = false;
    }
    isOpen =
      info.status === "open" &&
      Date.now() >= Date.parse(info.opens_at) &&
      Date.now() <= Date.parse(info.closes_at);
    form.hidden = !isOpen;
    closedMessage.hidden = isOpen;
  }

  function loadTurnstile() {
    const siteKey = config.turnstileSiteKey;
    if (!siteKey) {
      hint.textContent = "Spam protection is not configured on this site; submissions are unavailable.";
      submitButton.disabled = true;
      return;
    }
    widgetSlot.setAttribute("data-sitekey", siteKey);

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => {
      if (!window.turnstile) return;
      window.turnstile.render(widgetSlot, {
        sitekey: siteKey,
        callback: (token) => {
          turnstileToken = token;
        },
        "expired-callback": () => {
          turnstileToken = "";
        },
      });
    });
    script.addEventListener("error", () => {
      hint.textContent = "Spam protection could not load. Check your connection and reload the page.";
    });
    document.head.appendChild(script);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showStatus(status, "", "");
    if (!turnstileToken) {
      showStatus(status, "Please complete the spam check first.", "error");
      return;
    }
    submitButton.disabled = true;
    try {
      await apiFetch(`/api/consultations/${consultationId}/submissions`, {
        method: "POST",
        body: {
          feedback_text: form.elements.feedback_text.value,
          turnstile_token: turnstileToken,
          respondent_token: respondentToken(),
        },
      });
      form.hidden = true;
      showStatus(status, "Thank you. Your feedback was recorded.", "success");
    } catch (error) {
      if (error.status === 409) {
        showStatus(status, error.message || "Your response was already recorded.", "error");
      } else {
        showStatus(status, error.message || "Could not send feedback. Please try again.", "error");
      }
      submitButton.disabled = false;
      if (window.turnstile) window.turnstile.reset(widgetSlot);
      turnstileToken = "";
    }
  });

  if (!/^[0-9a-f-]{36}$/i.test(consultationId)) {
    document.getElementById("consult-meta").textContent =
      "This consultation link is incomplete. Ask your employer for the full link.";
    form.hidden = true;
    return;
  }

  apiFetch(`/api/consultations/${consultationId}/public`)
    .then((info) => {
      renderInfo(info);
      if (isOpen) loadTurnstile();
    })
    .catch((error) => {
      document.getElementById("consult-meta").textContent =
        error.status === 404
          ? "This consultation could not be found. Check the link with your employer."
          : "Could not load this consultation. Please try again later.";
      form.hidden = true;
    });
})();
