(function () {
  const { apiFetch, escapeHtml, getToken, showPaymentRequired, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");
  const meta = document.getElementById("summary-meta");
  const summarySection = document.getElementById("summary-section");
  const summaryText = document.getElementById("summary-text");
  const employerSection = document.getElementById("employer-section");
  const employerState = document.getElementById("employer-state");
  const themesBlock = document.getElementById("themes-block");
  const themeList = document.getElementById("theme-list");
  const editBlock = document.getElementById("edit-block");
  const editor = document.getElementById("summary-edit");
  const saveButton = document.getElementById("save-button");
  const publishButton = document.getElementById("publish-button");
  const publishOutcomesButton = document.getElementById("publish-outcomes-button");
  const generateButton = document.getElementById("generate-button");

  const consultationId = new URLSearchParams(window.location.search).get("id") || "";
  const token = getToken();
  let current = null;

  // Fixed theme points (mirrors the summary engine) so outcomes can be
  // recorded before any summary exists, e.g. small teams under the
  // generation threshold.
  const OUTCOME_THEMES = [
    ["distribution", "How tips are shared"],
    ["timing", "When tips are paid"],
    ["transparency", "Clarity and communication"],
    ["service_charge", "Service charge"],
    ["card_vs_cash", "Card, cash and fees"],
    ["roles", "Roles and eligibility"],
    ["consultation_process", "The consultation itself"],
  ];

  document.querySelectorAll("[data-auth-only]").forEach((element) => {
    element.hidden = !token;
  });

  function handleAuthError(error) {
    if (error.status === 401 && token) {
      window.TipPolicyKit.setToken("");
      window.location.replace("login.html");
      return true;
    }
    return false;
  }

  function renderSummary(data, isEmployer) {
    current = data;
    summarySection.hidden = false;
    summaryText.textContent = data.summary_text;
    meta.textContent = data.published_at
      ? `Published ${new Date(data.published_at).toLocaleDateString("en-GB")}`
      : "Not yet published";

    editBlock.hidden = !isEmployer || Boolean(data.published_at);
    saveButton.hidden = !isEmployer || Boolean(data.published_at);
    publishButton.hidden = !isEmployer || Boolean(data.published_at);
    publishOutcomesButton.hidden =
      !isEmployer || Boolean(data.published_at) || Boolean(data.outcomes_published_at);
    editor.value = data.summary_text;

    const outcomes = data.theme_outcomes || {};
    if (Array.isArray(data.themes) && (isEmployer || Object.keys(outcomes).length > 0)) {
      themesBlock.hidden = false;
      themeList.innerHTML = data.themes
        .map((theme) => {
          const counts = `${theme.responses} responses: ${theme.agree} agreeing, ${theme.disagree} disagreeing, ${theme.neutral} neutral`;
          const outcome = outcomes[theme.theme] || "";
          if (isEmployer && !data.published_at) {
            const isSaved = Boolean(outcome);
            // Distinctive CTA: single accent action, not scattered effects
            return `<li><strong class="theme-label">${escapeHtml(theme.label)}</strong> <span class="theme-counts">(${escapeHtml(counts)})</span>
              <div class="outcome-field ${isSaved ? "outcome-saved" : ""}">
                <label for="outcome-${escapeHtml(theme.theme)}">${isSaved ? "Saved" : "Your response and outcome"}</label>
                <textarea id="outcome-${escapeHtml(theme.theme)}" data-outcome-theme="${escapeHtml(theme.theme)}" rows="3" maxlength="2000" placeholder="Share what you observed and the result...">${escapeHtml(outcome)}</textarea>
                <button type="button" class="outcome-save-btn ${isSaved ? "saved" : ""}" data-outcome-save="${escapeHtml(theme.theme)}">${isSaved ? "Saved" : "Save outcome"}</button>
              </div></li>`;
          }
          return `<li><strong class="theme-label">${escapeHtml(theme.label)}</strong> <span class="theme-counts">(${escapeHtml(counts)})</span>${outcome ? `<br />${escapeHtml(outcome)}` : ""}</li>`;
        })
        .join("");
    }
  }

  async function loadSummary() {
    try {
      const data = await apiFetch(`/api/consultations/${consultationId}/summary`);
      renderSummary(data, Boolean(token));
      employerState.textContent = data.published_at
        ? "This summary is published and can no longer be edited."
        : data.outcomes_published_at
          ? "Responses are published to staff and can no longer be edited. You can still generate and publish the summary."
          : "Generate or regenerate from the responses, then edit and publish.";
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.status === 404) {
        if (token) {
          employerSection.hidden = false;
          employerState.textContent =
            "No summary yet. It can be generated once at least 5 responses are recorded. You can still record a response and outcome below; staff will see it once you publish responses.";
          meta.textContent = "No summary yet";
          themesBlock.hidden = false;
          let saved = {};
          let outcomesPublishedAt = null;
          try {
            const data = await apiFetch(`/api/consultations/${consultationId}/summary/outcomes`);
            saved = data.theme_outcomes || {};
            outcomesPublishedAt = data.outcomes_published_at || null;
          } catch {
            // Editors still render empty if the read fails.
          }
          publishOutcomesButton.hidden = Boolean(outcomesPublishedAt);
          if (outcomesPublishedAt) {
            employerState.textContent =
              "Responses are published to staff and can no longer be edited.";
          }
          themeList.innerHTML = OUTCOME_THEMES.map(([theme, label]) =>
            outcomesPublishedAt
              ? `<li><strong>${escapeHtml(label)}:</strong> ${escapeHtml(saved[theme] || "")}</li>`
              : `<li><strong class="theme-label">${escapeHtml(label)}</strong>
              <div class="field mt-1">
                <label for="outcome-${escapeHtml(theme)}">Your response and outcome - shown to staff once you publish responses</label>
                <textarea id="outcome-${escapeHtml(theme)}" data-outcome-theme="${escapeHtml(theme)}" rows="3" maxlength="2000">${escapeHtml(saved[theme] || "")}</textarea>
                <button type="button" class="btn btn-secondary btn-compact" data-outcome-save="${escapeHtml(theme)}">Save outcome</button>
              </div></li>`,
          ).join("");
        } else {
          meta.textContent = "This summary is not available.";
        }
        return;
      }
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not load the summary", "error"); }
    }
  }

  generateButton.addEventListener("click", async () => {
    showStatus(status, "", "");
    generateButton.disabled = true;
    try {
      await apiFetch(`/api/consultations/${consultationId}/summary/generate`, { method: "POST" });
      showStatus(status, "Summary generated.", "success");
      await loadSummary();
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not generate the summary", "error"); }
    } finally {
      generateButton.disabled = false;
    }
  });

  saveButton.addEventListener("click", async () => {
    showStatus(status, "", "");
    try {
      await apiFetch(`/api/consultations/${consultationId}/summary`, {
        method: "PUT",
        body: { summary_text: editor.value },
      });
      showStatus(status, "Changes saved.", "success");
      await loadSummary();
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not save changes", "error"); }
    }
  });

  publishButton.addEventListener("click", async () => {
    if (!window.confirm("Publish this summary? Affected workers will be able to read it. Responses and outcomes cannot be edited afterwards, and any unsaved outcome text will be lost — save each outcome first.")) {
      return;
    }
    showStatus(status, "", "");
    try {
      await apiFetch(`/api/consultations/${consultationId}/summary/publish`, { method: "POST" });
      showStatus(status, "Summary published.", "success");
      await loadSummary();
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not publish the summary", "error"); }
    }
  });

  publishOutcomesButton.addEventListener("click", async () => {
    if (
      !window.confirm(
        "Publish responses to staff? Staff will see your responses and outcomes, and they cannot be edited afterwards.",
      )
    ) {
      return;
    }
    showStatus(status, "", "");
    try {
      await apiFetch(`/api/consultations/${consultationId}/summary/outcomes/publish`, {
        method: "POST",
      });
      showStatus(status, "Responses published to staff.", "success");
      await loadSummary();
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not publish responses", "error"); }
    }
  });

  themeList.addEventListener("input", (event) => {
    const field = event.target.closest("textarea[data-outcome-theme]");
    if (!field) return;
    const theme = field.getAttribute("data-outcome-theme");
    const button = themeList.querySelector(`button[data-outcome-save="${theme}"]`);
    if (button) {
      button.disabled = false;
      button.textContent = "Save outcome";
    }
  });

  themeList.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-outcome-save]");
    if (!button) return;
    const theme = button.getAttribute("data-outcome-save");
    const field = themeList.querySelector(`textarea[data-outcome-theme="${theme}"]`);
    if (!field) return;
    showStatus(status, "", "");
    try {
      await apiFetch(`/api/consultations/${consultationId}/summary/outcomes`, {
        method: "PUT",
        body: { theme, response_text: field.value },
      });
      button.disabled = true;
      button.textContent = "Saved";
      showStatus(status, "Outcome saved. Other unsaved outcomes are untouched.", "success");
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not save the outcome", "error"); }
    }
  });

  document.getElementById("print-button").addEventListener("click", () => window.print());

  document.getElementById("download-button").addEventListener("click", async () => {
    const url = `${(window.TipPolicyKit.config.apiBaseUrl || "").replace(/\/+$/, "")}/api/consultations/${consultationId}/summary/download`;
    try {
      const response = await fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
      if (!response.ok) throw new Error("Download failed");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `tip-policy-summary-${consultationId.slice(0, 8)}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      showStatus(status, "Could not download the summary", "error");
    }
  });

  if (!/^[0-9a-f-]{36}$/i.test(consultationId)) {
    meta.textContent = "This link is incomplete. Open the summary from your consultations list.";
    return;
  }

  if (token) employerSection.hidden = false;
  loadSummary();
})();
