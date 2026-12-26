(function () {
  const { apiFetch, setToken, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");

  const tabs = Array.from(document.querySelectorAll(".tab"));
  function activate(tab) {
    tabs.forEach((item) => {
      const selected = item === tab;
      item.setAttribute("aria-selected", String(selected));
      const panel = document.getElementById(item.getAttribute("aria-controls"));
      if (panel) panel.hidden = !selected;
    });
    showStatus(status, "", "");
  }
  tabs.forEach((tab) => tab.addEventListener("click", () => activate(tab)));

  function handleAuthSuccess(data) {
    if (!data || !data.token) throw new Error("Missing session token");
    setToken(data.token);
    window.location.assign("/onboarding.html");
  }

  async function submitForm(formId, path, onSuccess) {
    const form = document.getElementById(formId);
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      showStatus(status, "", "");
      const fields = Object.fromEntries(new FormData(form).entries());
      try {
        const data = await apiFetch(path, { method: "POST", body: fields });
        if (onSuccess) await onSuccess(data);
      } catch (error) {
        showStatus(status, error.message || "Something went wrong", "error");
      }
    });
  }

  submitForm("login-form", "/api/auth/login", handleAuthSuccess);
  submitForm("register-form", "/api/auth/register", handleAuthSuccess);
  submitForm("forgot-form", "/api/auth/forgot-password", () => {
    showStatus(
      status,
      "If an account exists for that email, a password reset link has been issued.",
      "success",
    );
  });
  submitForm("reset-form", "/api/auth/reset-password", () => {
    setToken("");
    showStatus(status, "Password updated. Please log in with your new password.", "success");
    activate(document.getElementById("tab-login"));
  });

  // Reset emails link here with ?token=...: pre-fill the reset form.
  const urlToken = new URLSearchParams(window.location.search).get("token");
  if (urlToken) {
    const tokenInput = document.getElementById("reset-token");
    if (tokenInput) tokenInput.value = urlToken;
    const forgotTab = document.getElementById("tab-forgot");
    if (forgotTab) activate(forgotTab);
    window.history.replaceState({}, "", window.location.pathname);
  }
})();
