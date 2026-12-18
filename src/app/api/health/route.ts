/** Liveness probe for uptime monitors. Reveals no configuration or secrets. */
export function GET() {
  return Response.json({ status: "ok", service: "lendloop-web" });
}
