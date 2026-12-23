(function () {
  const { apiFetch, getToken, setToken, escapeHtml, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");
  const list = document.getElementById("profile-list");

  if (!getToken()) {
    window.location.replace("/login.html");
    return;
  }

  document.getElementById("logout-button").addEventListener("click", async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear local session regardless of server response.
    }
    setToken("");
    window.location.assign("/login.html");
  });

  function render(business) {
    let arrangements = "Not recorded";
    if (business.tipping_arrangements) {
      try {
        const parsed = JSON.parse(business.tipping_arrangements);
        arrangements = Object.entries(parsed)
          .map(([key, value]) => `${key.replace(/_/g, " ")}: ${value}`)
          .join("; ");
      } catch {
        arrangements = "Not recorded";
      }
    }
    const rows = [
      ["Business name", business.name],
      ["Business type", business.business_type.replace(/_/g, " ")],
      ["Workplace location", business.workplace_location],
      ["Jurisdiction", business.jurisdiction],
      ["Number of workers", String(business.worker_count)],
      ["Tipping arrangements", arrangements],
      ["Existing policy status", business.existing_policy_status || "Not recorded"],
      ["Consultation required", business.consultation_required ? "Recorded as required" : "Not recorded"],
    ];
    list.innerHTML = rows
      .map(
        ([label, value]) =>
          `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`,
      )
      .join("");
  }

  apiFetch("/api/business")
    .then(render)
    .catch((error) => {
      if (error.status === 404) {
        window.location.replace("/onboarding.html");
        return;
      }
      if (error.status === 401) {
        setToken("");
        window.location.replace("/login.html");
        return;
      }
      showStatus(status, error.message || "Could not load your dashboard", "error");
    });
})();
