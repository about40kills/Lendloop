/**
 * Zod schemas for business-rule validation.
 *
 * Convex argument validators (`v.*`) enforce types at the function boundary;
 * these schemas enforce content rules (lengths, enums, trimming). The same
 * schemas are used by React forms so the UI and backend never disagree —
 * but the backend always re-validates.
 */
import { z } from "zod";
import {
  DATE_ERROR_MESSAGES,
  LIMITS,
  NOTIFICATION_EVENT_TYPES,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
  validateLoanDates,
} from "./domain";

/** Strip ASCII control characters (keeping tab/newline/CR) and trim. */
export function sanitizeText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

const cleanString = (min: number, max: number, label: string) =>
  z
    .string()
    .transform(sanitizeText)
    .pipe(
      z
        .string()
        .min(min, `${label} must be at least ${min} characters.`)
        .max(max, `${label} must be at most ${max} characters.`),
    );

export const toolInputSchema = z.object({
  name: cleanString(LIMITS.toolNameMin, LIMITS.toolNameMax, "Tool name"),
  category: z.enum(TOOL_CATEGORIES, { message: "Choose a valid category." }),
  condition: z.enum(TOOL_CONDITIONS, { message: "Choose a valid condition." }),
  description: cleanString(0, LIMITS.descriptionMax, "Description"),
});
export type ToolInput = z.infer<typeof toolInputSchema>;

export const loanDatesSchema = z
  .object({
    startDate: z.string(),
    endDate: z.string(),
  })
  .superRefine((value, ctx) => {
    const error = validateLoanDates(value.startDate, value.endDate);
    if (error) {
      ctx.addIssue({
        code: "custom",
        message: DATE_ERROR_MESSAGES[error],
        path: [error === "invalid_end" || error === "end_before_start" ? "endDate" : "startDate"],
      });
    }
  });

/** Payload n8n sends back after attempting a notification delivery. */
export const deliveryResultSchema = z.object({
  eventId: z.string().min(8).max(100),
  status: z.enum(["sent", "failed"]),
  provider: z.string().min(1).max(40),
  errorMessage: z.string().max(500).optional(),
});

/** Payload n8n sends back after attempting an overdue reminder. */
export const reminderResultSchema = z.object({
  loanId: z.string().min(1).max(64),
  period: z.number().int().min(0).max(50),
  idempotencyKey: z.string().min(1).max(200),
  status: z.enum(["sent", "failed"]),
  provider: z.string().min(1).max(40),
  errorMessage: z.string().max(500).optional(),
});

/** Payload the n8n error workflow sends to Convex. */
export const workflowErrorSchema = z.object({
  workflowName: z.string().min(1).max(200),
  executionId: z.string().max(100).optional(),
  errorSummary: z.string().max(500),
  failedAt: z.string().max(40),
});

export const notificationEventTypeSchema = z.enum(NOTIFICATION_EVENT_TYPES);

/** Turn a Zod error into one safe, user-facing message. */
export function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input.";
}
