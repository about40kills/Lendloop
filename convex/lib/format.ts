/** First name only — used wherever other members see a person. */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "Neighbor";
}
