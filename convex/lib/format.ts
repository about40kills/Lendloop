/** First name only — used wherever other members see a person. */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "Neighbor";
}

/** Never store provider internals verbatim: trim and strip anything URL/secret-like. */
export function sanitizeError(message: string): string {
  return message
    .replace(/https?:\/\/\S+/g, "[url]")
    .replace(/(sha256=)?[a-f0-9]{32,}/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}
