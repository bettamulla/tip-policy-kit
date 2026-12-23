(function () {
  const { apiFetch, getToken, showStatus } = window.TipPolicyKit || {};
  const status = document.getElementById("form-status");
  const form = document.getElementById("business-form");

  if (!getToken()) {
    window.location.replace("/login.html");
    return;
  }

  function collect() {
    const data = Object.fromEntries(new FormData(form).entries());
    const arrangements = {};
    ["card_tips", "service_charge", "cash_tips", "distribution"].forEach((key) => {
      const value = String(data[key] || "").trim();
      if (value) arrangements[key] = value;
    });
    return {
      name: String(data.name || "").trim(),
      business_type: data.business_type,
      workplace_location: String(data.workplace_location || "").trim(),
      jurisdiction: data.jurisdiction,
      worker_count: Number(data.worker_count),
      tipping_arrangements: Object.keys(arrangements).length ? arrangements : null,
      existing_policy_status: data.existing_policy_status || null,
      consultation_required: form.elements.consultation_required.checked,
    };
  }

  async function load() {
    try {
      const business = await apiFetch("/api/business");
      Object.entries({
        name: business.name,
        business_type: business.business_type,
        workplace_location: business.workplace_location,
        jurisdiction: business.jurisdiction,
        worker_count: business.worker_count,
        existing_policy_status: business.existing_policy_status || "",
        consultation_required: Boolean(business.consultation_required),
      }).forEach(([key, value]) => {
        const field = form.elements[key];
        if (!field) return;
        if (field.type === "checkbox") field.checked = value;
        else field.value = value;
      });
      if (business.tipping_arrangements) {
        let arrangements = {};
        try {
          arrangements = JSON.parse(business.tipping_arrangements);
        } catch {
          arrangements = {};
        }
        Object.keys(arrangements).forEach((key) => {
          if (form.elements[key]) form.elements[key].value = String(arrangements[key] || "");
        });
      }
    } catch (error) {
      if (error.status !== 404) {
        showStatus(status, error.message || "Could not load your profile", "error");
      }
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showStatus(status, "", "");
    try {
      await apiFetch("/api/business", { method: "PUT", body: collect() });
      showStatus(status, "Business profile saved.", "success");
    } catch (error) {
      showStatus(status, error.message || "Could not save your profile", "error");
    }
  });

  load();
})();
