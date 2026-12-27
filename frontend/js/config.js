/**
 * Public, human-controlled configuration for the static Cloudflare Pages site.
 * No secrets belong here. Set paymentLinkUrl to the public Stripe Payment Link
 * URL created and configured by the business operator (Milestone 4).
 * apiBaseUrl is left empty for same-origin requests; set to the Worker origin
 * when the API is deployed on a separate domain.
 */
window.TIP_POLICY_KIT_CONFIG = Object.freeze({
  apiBaseUrl: "https://tip-policy-kit-api.vailmoot-tip-policy.workers.dev",
  devNoAuth: true,
  paymentLinkUrl: "",
  // Public Turnstile site key (never the secret). For local dev, Cloudflare's
  // always-pass test key is "1x00000000000000000000AA"; the server must then
  // use the matching test secret. Leave empty to disable submissions.
  turnstileSiteKey: "1x00000000000000000000AA",
});
