(function () {
  const { apiFetch, config, escapeHtml, getToken, setToken, showPaymentRequired, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");
  const form = document.getElementById("create-form");
  const list = document.getElementById("policy-list");
  const emptyMessage = document.getElementById("empty-message");
  const editorSection = document.getElementById("editor-section");
  const editor = document.getElementById("policy-content");
  const saveButton = document.getElementById("save-button");
  const cancelButton = document.getElementById("cancel-button");
  const consultationSelect = document.getElementById("consultation_id");

  let editingId = null;

  if (!getToken()) {
    window.location.replace("login.html");
    return;
  }

  function handleAuthError(error) {
    if (error.status === 401) {
      setToken("");
      window.location.replace("login.html");
      return true;
    }
    return false;
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function apiBase() {
    return (config.apiBaseUrl || "").replace(/\/+$/, "");
  }

  function render(policies) {
    emptyMessage.hidden = policies.length > 0;
    list.innerHTML = policies
      .map((policy) => {
        const isDraft = policy.status === "draft";
        const meta = [
          policy.policy_type,
          `version ${policy.version}`,
          policy.status,
          policy.next_review_date ? `review by ${formatDate(policy.next_review_date)}` : "",
        ]
          .filter(Boolean)
          .join(", ");
        return `
          <article class="stock panel consultation-item" data-id="${escapeHtml(policy.id)}">
            <div class="item-head">
              <h3>Tipping policy, ${escapeHtml(policy.policy_type)} v${Number(policy.version)}</h3>
              <span class="chip${isDraft ? " chip-draft" : ""}">${escapeHtml(policy.status)}</span>
            </div>
            <p class="field-hint">${escapeHtml(meta)}</p>
            <div class="consultation-actions">
              ${isDraft ? `<button type="button" class="btn btn-secondary btn-compact" data-action="edit" data-id="${escapeHtml(policy.id)}">Edit</button>` : ""}
              ${isDraft ? `<button type="button" class="btn btn-secondary btn-compact" data-action="finalise" data-id="${escapeHtml(policy.id)}">Finalise</button>` : ""}
              <button type="button" class="btn btn-secondary btn-compact" data-action="download" data-id="${escapeHtml(policy.id)}" data-format="pdf">Download PDF</button>
              <button type="button" class="btn btn-secondary btn-compact" data-action="download" data-id="${escapeHtml(policy.id)}" data-format="md">Download markdown</button>
            </div>
          </article>`;
      })
      .join("");
  }

  async function loadPolicies() {
    const data = await apiFetch("/api/policies");
    render(data.policies);
    return data.policies;
  }

  async function loadConsultations() {
    try {
      const data = await apiFetch("/api/consultations");
      for (const consultation of data.consultations) {
        const option = document.createElement("option");
        option.value = consultation.id;
        option.textContent = consultation.title;
        consultationSelect.appendChild(option);
      }
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.status !== 400) {
        if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not load consultations", "error"); }
      }
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showStatus(status, "", "");
    const fields = Object.fromEntries(new FormData(form).entries());
    try {
      await apiFetch("/api/policies", {
        method: "POST",
        body: {
          policy_type: fields.policy_type,
          consultation_id: fields.consultation_id || null,
        },
      });
      showStatus(status, "Draft generated.", "success");
      await loadPolicies();
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not generate the draft", "error"); }
    }
  });

  list.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const id = button.getAttribute("data-id");
    const action = button.getAttribute("data-action");

    if (action === "edit") {
      try {
        const policy = await apiFetch(`/api/policies/${id}`);
        editingId = id;
        editor.value = policy.content;
        editorSection.hidden = false;
        editorSection.scrollIntoView({ behavior: "smooth", block: "start" });
        editor.focus();
      } catch (error) {
        if (handleAuthError(error)) return;
        if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not load the policy", "error"); }
      }
      return;
    }

    if (action === "finalise") {
      if (!window.confirm("Finalise this policy? It becomes read-only and the three-year review date is set.")) return;
      try {
        await apiFetch(`/api/policies/${id}/finalise`, { method: "POST" });
        showStatus(status, "Policy finalised. Review date recorded.", "success");
        await loadPolicies();
      } catch (error) {
        if (handleAuthError(error)) return;
        if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not finalise the policy", "error"); }
      }
      return;
    }

    if (action === "download") {
      const format = button.getAttribute("data-format") || "pdf";
      try {
        const response = await fetch(`${apiBase()}/api/policies/${id}/download?format=${format}`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        if (!response.ok) throw new Error("Download failed");
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = `tipping-policy.${format === "md" ? "md" : "pdf"}`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(objectUrl);
      } catch {
        showStatus(status, "Could not download the document", "error");
      }
    }
  });

  saveButton.addEventListener("click", async () => {
    if (!editingId) return;
    showStatus(status, "", "");
    try {
      await apiFetch(`/api/policies/${editingId}`, {
        method: "PUT",
        body: { content: editor.value },
      });
      showStatus(status, "Draft saved.", "success");
      await loadPolicies();
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not save the draft", "error"); }
    }
  });

  cancelButton.addEventListener("click", () => {
    editingId = null;
    editorSection.hidden = true;
    editor.value = "";
  });

  loadPolicies().catch((error) => {
    if (handleAuthError(error)) return;
    if (error.status === 400 && error.code === "BUSINESS_REQUIRED") {
      showStatus(status, "Complete your business profile first.", "error");
      return;
    }
    if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not load policies", "error"); }
  });
  loadConsultations();
})();
