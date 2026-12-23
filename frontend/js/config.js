/**
 * Public, human-controlled configuration for the static Cloudflare Pages site.
 * No secrets belong here. Set paymentLinkUrl to the public Stripe Payment Link
 * URL created and configured by the business operator (Milestone 4).
 * apiBaseUrl is left empty for same-origin requests; set to the Worker origin
 * when the API is deployed on a separate domain.
 */
window.TIP_POLICY_KIT_CONFIG = Object.freeze({
  apiBaseUrl: "",
  paymentLinkUrl: "",
});
