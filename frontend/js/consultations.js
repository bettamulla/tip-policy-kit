(function () {
  const { apiFetch, escapeHtml, getToken, setToken, showPaymentRequired, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");
  const form = document.getElementById("create-form");
  const list = document.getElementById("consultation-list");
  const emptyMessage = document.getElementById("empty-message");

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
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function formatType(value) {
    return value === "policy_revision" ? "Policy revision" : "Proposed policy";
  }

  function render(items) {
    emptyMessage.hidden = items.length > 0;
    list.innerHTML = items
      .map((item) => {
        const publicLink = `${window.location.origin}/consult.html?id=${item.id}`;
        const closed = item.status !== "open";
        return `
          <article class="stock panel consultation-item" data-id="${escapeHtml(item.id)}">
            <div class="item-head">
              <h3>${escapeHtml(item.title)}</h3>
              <span class="chip${closed ? " chip-draft" : ""}">${escapeHtml(item.status)}</span>
            </div>
            <p class="field-hint">
              ${escapeHtml(formatType(item.consultation_type))} · ${escapeHtml(item.status)} · responses: ${Number(item.submission_count) || 0}${item.eligible_worker_count ? ` of ${Number(item.eligible_worker_count)} in cohort` : ""}
            </p>
            <p>Open from ${escapeHtml(formatDate(item.opens_at))} to ${escapeHtml(formatDate(item.closes_at))}.</p>
            ${item.representative_name ? `<p class="field-hint">Representative: ${escapeHtml(item.representative_name)}${item.representative_role ? ` (${escapeHtml(item.representative_role)})` : ""}${item.representative_involved_at ? `, involved from ${escapeHtml(formatDate(item.representative_involved_at))}` : ""}</p>` : ""}
            ${item.invite_method || item.notified_at ? `<p class="field-hint">${item.invite_method ? `Invited via ${escapeHtml(item.invite_method)}` : "Invited"}${item.notified_at ? ` · notified ${escapeHtml(formatDate(item.notified_at))}` : ""}</p>` : ""}
            ${item.eligible_worker_count ? `<p class="field-hint">Response rate: ${Math.round(((Number(item.submission_count) || 0) / Number(item.eligible_worker_count)) * 100)}%</p>` : ""}
            <div class="consultation-actions">
              <a class="btn btn-secondary btn-compact" href="summary.html?id=${escapeHtml(item.id)}">Summary</a>
              <button type="button" class="btn btn-secondary btn-compact" data-action="copy" data-link="${escapeHtml(publicLink)}">Copy staff link</button>
              <a class="btn btn-secondary btn-compact" href="${escapeHtml(publicLink)}" target="_blank" rel="noopener">Open staff form</a>
              <button type="button" class="btn btn-secondary btn-compact" data-action="close" data-id="${escapeHtml(item.id)}" ${closed ? "disabled" : ""}>
                ${closed ? "Closed" : "Close consultation"}
              </button>
            </div>
          </article>`;
      })
      .join("");
  }

  async function load() {
    try {
      const data = await apiFetch("/api/consultations");
      render(data.consultations);
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.status === 400 && error.code === "BUSINESS_REQUIRED") {
        showStatus(status, "Complete your business profile first.", "error");
        return;
      }
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not load consultations", "error"); }
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showStatus(status, "", "");
    const fields = Object.fromEntries(new FormData(form).entries());
    const toIso = (value) => (value ? new Date(value).toISOString() : "");
    try {
      await apiFetch("/api/consultations", {
        method: "POST",
        body: {
          consultation_type: fields.consultation_type,
          title: fields.title,
          description: fields.description || null,
          opens_at: toIso(fields.opens_at),
          closes_at: toIso(fields.closes_at),
          representative_involved: form.elements.representative_involved.checked,
          representative_name: fields.representative_name?.trim() || null,
          representative_role: fields.representative_role?.trim() || null,
          representative_involved_at: fields.representative_involved_at || null,
          invite_method: fields.invite_method?.trim() || null,
          notified_at: fields.notified_at || null,
        },
      });
      form.reset();
      showStatus(status, "Consultation created. Share the staff link from the list.", "success");
      await load();
    } catch (error) {
      if (handleAuthError(error)) return;
      if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not create the consultation", "error"); }
    }
  });

  list.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.getAttribute("data-action");

    if (action === "copy") {
      const link = button.getAttribute("data-link") || "";
      try {
        await navigator.clipboard.writeText(link);
        showStatus(status, "Staff link copied.", "success");
      } catch {
        showStatus(status, link, "success");
      }
      return;
    }

    if (action === "close") {
      const id = button.getAttribute("data-id");
      if (!window.confirm("Close this consultation? Staff will no longer be able to respond.")) return;
      try {
        await apiFetch(`/api/consultations/${id}/close`, { method: "POST" });
        showStatus(status, "Consultation closed.", "success");
        await load();
      } catch (error) {
        if (handleAuthError(error)) return;
        if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not close the consultation", "error"); }
      }
    }
  });

  load();
})();
