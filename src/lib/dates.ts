import { format, parseISO } from "date-fns";

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** "Jun 16, 2026" from a YYYY-MM-DD string (UTC calendar date). */
export function formatDay(isoDate: string): string {
  return format(parseISO(isoDate), "MMM d, yyyy");
}

export function formatRange(startDate: string, endDate: string): string {
  return startDate === endDate ? formatDay(startDate) : `${formatDay(startDate)} – ${formatDay(endDate)}`;
}

export function formatTimestamp(ms: number): string {
  return format(new Date(ms), "MMM d, yyyy 'at' h:mm a");
}
