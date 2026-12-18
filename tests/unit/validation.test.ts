import { describe, expect, it } from "vitest";
import {
  deliveryResultSchema,
  reminderResultSchema,
  sanitizeText,
  toolInputSchema,
} from "../../convex/lib/validation";

const validTool = {
  name: "Cordless Drill",
  category: "Power Tools",
  condition: "Good",
  description: "18V drill with two batteries.",
};

describe("toolInputSchema", () => {
  it("accepts and trims a valid tool", () => {
    const parsed = toolInputSchema.parse({ ...validTool, name: "  Cordless Drill  " });
    expect(parsed.name).toBe("Cordless Drill");
  });
  it("rejects empty or whitespace-only names", () => {
    expect(toolInputSchema.safeParse({ ...validTool, name: "   " }).success).toBe(false);
  });
  it("rejects names over 80 characters", () => {
    expect(toolInputSchema.safeParse({ ...validTool, name: "x".repeat(81) }).success).toBe(false);
  });
  it("rejects descriptions over 1000 characters", () => {
    expect(
      toolInputSchema.safeParse({ ...validTool, description: "x".repeat(1001) }).success,
    ).toBe(false);
  });
  it("rejects unknown categories and conditions", () => {
    expect(toolInputSchema.safeParse({ ...validTool, category: "Weapons" }).success).toBe(false);
    expect(toolInputSchema.safeParse({ ...validTool, condition: "Broken" }).success).toBe(false);
  });
});

describe("sanitizeText", () => {
  it("strips control characters and trims", () => {
    expect(sanitizeText("  Drill\u0000\u0007 ")).toBe("Drill");
  });
  it("keeps newlines and tabs in descriptions", () => {
    expect(sanitizeText("line1\nline2\tend")).toBe("line1\nline2\tend");
  });
});

describe("n8n write-back schemas", () => {
  it("accepts a valid delivery result", () => {
    expect(
      deliveryResultSchema.safeParse({ eventId: "evt_12345678", status: "sent", provider: "mock" })
        .success,
    ).toBe(true);
  });
  it("rejects unknown statuses and missing fields", () => {
    expect(deliveryResultSchema.safeParse({ eventId: "evt_12345678", status: "ok" }).success).toBe(
      false,
    );
    expect(reminderResultSchema.safeParse({ loanId: "x", status: "sent" }).success).toBe(false);
  });
});
