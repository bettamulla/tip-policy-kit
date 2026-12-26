(function () {
  const config = window.TIP_POLICY_KIT_CONFIG || {};

  document.querySelectorAll("[data-purchase-cta]").forEach((button) => {
    const url = config.paymentLinkUrl;
    if (!url) {
      button.disabled = true;
      button.setAttribute(
        "title",
        "Set the public Stripe Payment Link URL in frontend/js/config.js",
      );
      return;
    }
    document.body.classList.add("has-payment-link");
    button.disabled = false;
    button.addEventListener("click", () => {
      window.location.assign(url);
    });
  });
})();
