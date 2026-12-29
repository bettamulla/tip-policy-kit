(function () {
  const { apiFetch, config, escapeHtml, getToken, setToken, showPaymentRequired, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");

  if (!getToken()) {
    window.location.replace("login.html");
    return;
  }

  document.getElementById("logout-button").addEventListener("click", async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear the local session regardless of the server response.
    }
    setToken("");
    window.location.assign("login.html");
  });

  function redirectFor(error) {
    if (error.status === 401) {
      setToken("");
      window.location.replace("login.html");
      return true;
    }
    if (error.status === 404) {
      window.location.replace("onboarding.html");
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

  function daysUntil(value) {
    return Math.ceil((Date.parse(value) - Date.now()) / 86_400_000);
  }

  function apiBase() {
    return (config.apiBaseUrl || "").replace(/\/+$/, "");
  }

  async function downloadFile(url, fallbackName) {
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) throw new Error("Download failed");
      const disposition = response.headers.get("Content-Disposition") || "";
      const named = /filename="([^"]+)"/.exec(disposition);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = named ? named[1] : fallbackName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      showStatus(status, "Could not download the document", "error");
    }
  }

  function downloadPolicy(id, format) {
    return downloadFile(
      `${apiBase()}/api/policies/${id}/download?format=${format}`,
      `tipping-policy.${format === "md" ? "md" : "pdf"}`,
    );
  }

  document.getElementById("export-button").addEventListener("click", () => {
    downloadFile(`${apiBase()}/api/business/export`, "tip-policy-kit-export.json");
  });

  document.getElementById("export-pdf-button").addEventListener("click", () => {
    downloadFile(`${apiBase()}/api/business/export?format=pdf`, "tip-policy-kit-export.pdf");
  });

  function renderBusiness(business) {
    const arrangements = (() => {
      if (!business.tipping_arrangements) return "Not recorded";
      try {
        const parsed = JSON.parse(business.tipping_arrangements);
        const parts = Object.entries(parsed).map(
          ([key, value]) => `${key.replace(/_/g, " ")}: ${value}`,
        );
        return parts.length ? parts.join("; ") : "Not recorded";
      } catch {
        return "Not recorded";
      }
    })();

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
    document.getElementById("profile-list").innerHTML = rows
      .map(
        ([label, value]) =>
          `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`,
      )
      .join("");

  }

  function renderPayment(payment) {
    const section = document.getElementById("payment-section");
    const list = document.getElementById("payment-list");
    if (!payment || payment.__missing) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    const amount = new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: (payment.currency || "gbp").toUpperCase(),
    }).format((payment.amount || 0) / 100);
    const rows = [
      ["Status", payment.status],
      ["Amount", amount],
      ["Recorded", formatDate(payment.created_at)],
    ];
    list.innerHTML = rows
      .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
      .join("");
  }

  function renderConsultations(consultations) {
    const container = document.getElementById("consultation-list");
    document.getElementById("consultations-empty").hidden = consultations.length > 0;
    container.innerHTML = consultations
      .map((item) => {
        const rate = item.eligible_worker_count
          ? `${Math.round(((Number(item.submission_count) || 0) / Number(item.eligible_worker_count)) * 100)}% response rate`
          : null;
        const invite = [
          item.invite_method ? `Invited via ${item.invite_method}` : null,
          item.notified_at ? `notified ${formatDate(item.notified_at)}` : null,
          rate,
        ]
          .filter(Boolean)
          .join(", ");
        const meta = [
          [item.consultation_type.replace(/_/g, " "), item.status, `${Number(item.submission_count) || 0} responses`].join(", "),
          invite,
        ]
          .filter(Boolean)
          .join(". ");
        return `
          <article class="consultation-item" data-id="${escapeHtml(item.id)}">
            <div class="item-head">
              <h3>${escapeHtml(item.title)}</h3>
              <span class="chip${item.status === "open" ? "" : " chip-draft"}">${escapeHtml(item.status)}</span>
            </div>
            <p class="field-hint">${escapeHtml(meta)}. Open ${escapeHtml(formatDate(item.opens_at))} to ${escapeHtml(formatDate(item.closes_at))}.</p>
            <div class="consultation-actions">
              <a class="text-link" href="summary.html?id=${escapeHtml(item.id)}">Summary</a>
              <a class="text-link" href="consult.html?id=${escapeHtml(item.id)}" target="_blank" rel="noopener">Staff form</a>
            </div>
          </article>`;
      })
      .join("");
  }

  async function renderSummaries(consultations) {
    const container = document.getElementById("summary-list");
    const results = await Promise.allSettled(
      consultations.map((consultation) =>
        apiFetch(`/api/consultations/${consultation.id}/summary`).then((summary) => ({
          consultation,
          summary,
        })),
      ),
    );
    const items = results
      .filter((result) => result.status === "fulfilled")
      .map((result) => result.value);

    document.getElementById("summaries-empty").hidden = items.length > 0;
    container.innerHTML = items
      .map(({ consultation, summary }) => {
        const state = summary.published_at
          ? `Published ${formatDate(summary.published_at)}`
          : "Draft, not published";
        return `
          <article class="consultation-item" data-id="${escapeHtml(consultation.id)}">
            <div class="item-head">
              <h3>${escapeHtml(consultation.title)}</h3>
              <span class="chip${summary.published_at ? "" : " chip-draft"}">${summary.published_at ? "Published" : "Draft"}</span>
            </div>
            <p class="field-hint">${escapeHtml(state)}</p>
            <div class="consultation-actions">
              <a class="text-link" href="summary.html?id=${escapeHtml(consultation.id)}">Open summary</a>
            </div>
          </article>`;
      })
      .join("");
  }

  function renderPolicies(policies) {
    const container = document.getElementById("policy-list");
    document.getElementById("policies-empty").hidden = policies.length > 0;
    container.innerHTML = policies
      .map((policy) => {
        const meta = [
          policy.policy_type,
          `version ${policy.version}`,
          policy.status,
          policy.next_review_date ? `review by ${formatDate(policy.next_review_date)}` : "",
        ]
          .filter(Boolean)
          .join(", ");
        return `
          <article class="consultation-item" data-id="${escapeHtml(policy.id)}">
            <div class="item-head">
              <h3>Tipping policy, ${escapeHtml(policy.policy_type)} v${Number(policy.version)}</h3>
              <span class="chip${policy.status === "final" ? "" : " chip-draft"}">${escapeHtml(policy.status)}</span>
            </div>
            <p class="field-hint">${escapeHtml(meta)}</p>
            <div class="consultation-actions">
              <button type="button" class="text-link" data-download="${escapeHtml(policy.id)}" data-format="pdf">Download PDF</button>
            </div>
          </article>`;
      })
      .join("");
  }

  function renderReviews(policies) {
    const container = document.getElementById("review-list");
    const reviews = policies
      .filter((policy) => policy.next_review_date)
      .sort((a, b) => Date.parse(a.next_review_date) - Date.parse(b.next_review_date));

    document.getElementById("reviews-empty").hidden = reviews.length > 0;
    container.innerHTML = reviews
      .map((policy) => {
        const days = daysUntil(policy.next_review_date);
        const when =
          days < 0
            ? `overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"}`
            : `due in ${days} day${days === 1 ? "" : "s"}`;
        const chipClass = days < 0 ? "chip chip-overdue" : days <= 90 ? "chip" : "chip chip-draft";
        const chipText = days < 0 ? "Overdue" : days <= 90 ? "Due soon" : "Scheduled";
        return `
          <article class="consultation-item" data-id="${escapeHtml(policy.id)}">
            <div class="item-head">
              <h3>${escapeHtml(formatDate(policy.next_review_date))}</h3>
              <span class="${chipClass}">${chipText}</span>
            </div>
            <p class="field-hint">Three-year review of ${escapeHtml(policy.policy_type)} v${Number(policy.version)}, ${escapeHtml(when)}.</p>
          </article>`;
      })
      .join("");
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function renderOverview(business, consultations, policies) {
    setText("ov-business", business.name || "-");
    const place = [business.business_type, business.workplace_location]
      .filter(Boolean)
      .map((part) => String(part).replace(/_/g, " "))
      .join(" ");
    setText("ov-business-sub", place || "Profile incomplete");

    const openCount = consultations.filter((item) => item.status === "open").length;
    setText("ov-consultations", String(consultations.length));
    setText("ov-consultations-sub", openCount ? `${openCount} open` : "None open");

    const finalCount = policies.filter((policy) => policy.status === "final").length;
    setText("ov-policies", String(policies.length));
    setText("ov-policies-sub", finalCount ? `${finalCount} finalised` : "None finalised");

    const upcoming = policies
      .filter((policy) => policy.next_review_date)
      .sort((a, b) => Date.parse(a.next_review_date) - Date.parse(b.next_review_date))[0];
    if (upcoming) {
      const days = daysUntil(upcoming.next_review_date);
      setText("ov-review", formatDate(upcoming.next_review_date));
      setText(
        "ov-review-sub",
        days < 0
          ? `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"}`
          : `Due in ${days} day${days === 1 ? "" : "s"}`,
      );
    } else {
      setText("ov-review", "None yet");
      setText("ov-review-sub", "Finalise a policy to set a date");
    }
  }

  // Outcome field styling shared with summary.js
  document.addEventListener("input", (event) => {
    const field = event.target.closest("textarea[data-outcome-theme]");
    if (!field) return;
    const theme = field.getAttribute("data-outcome-theme");
    const buttons = document.querySelectorAll(`button[data-outcome-save="${theme}"]`);
    buttons.forEach((btn) => {
      btn.disabled = false;
      btn.textContent = "Save outcome";
    });
  });

  function handleError(error) {
    if (redirectFor(error)) return;
    if (error.code === "PAYMENT_REQUIRED") { void showPaymentRequired(status); } else { showStatus(status, error.message || "Could not load dashboard", "error"); }
  }

  async function load() {
    let business;
    try {
      business = await apiFetch("/api/business");
    } catch (error) {
      handleError(error);
      return;
    }
    renderBusiness(business);

    const [consultations, policies, payment] = await Promise.allSettled([
      apiFetch("/api/consultations"),
      apiFetch("/api/policies"),
      apiFetch("/api/payments/status"),
    ]);

    renderOverview(
      business,
      consultations.status === "fulfilled" ? consultations.value.consultations : [],
      policies.status === "fulfilled" ? policies.value.policies : [],
    );

    if (consultations.status === "fulfilled") {
      const items = consultations.value.consultations;
      renderConsultations(items);
      await renderSummaries(items);
    } else {
      handleError(consultations.reason);
    }

    if (policies.status === "fulfilled") {
      const items = policies.value.policies;
      renderPolicies(items);
      renderReviews(items);
    } else {
      handleError(policies.reason);
    }

    if (payment.status === "fulfilled") {
      renderPayment(payment.value);
    } else if (payment.reason && payment.reason.status === 404) {
      renderPayment({ __missing: true });
    } else if (payment.reason) {
      handleError(payment.reason);
    }
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-download]");
    if (!button) return;
    downloadPolicy(button.getAttribute("data-download"), button.getAttribute("data-format") || "pdf");
  });

  load();
})();
