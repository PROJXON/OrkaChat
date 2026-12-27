export function secured(res: Response, https: boolean, portalUrl?: string, framer = "", ariaUrl = "", openerPolicy = "same-origin"): Response {
  const portal = portalUrl ? ` ${new URL(portalUrl).origin}` : "";
  const h = res.headers;
  h.set("content-security-policy", `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; frame-src blob:${ariaUrl && ` ${ariaUrl}`}; object-src blob:; connect-src 'self'; form-action 'self'${portal}; base-uri 'none'; frame-ancestors ${framer || "'none'"}`);
  h.set("x-content-type-options", "nosniff");
  if (!framer) h.set("x-frame-options", "DENY");
  h.set("cross-origin-resource-policy", "same-origin");
  h.set("referrer-policy", "same-origin");
  h.set("cross-origin-opener-policy", openerPolicy);
  h.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  if (!h.get("cache-control")?.startsWith("private,")) h.set("cache-control", "no-store");
  if (https) h.set("strict-transport-security", "max-age=31536000");
  return res;
}
