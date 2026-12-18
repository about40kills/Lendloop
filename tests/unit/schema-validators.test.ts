import { describe, expect, it } from "vitest";
import {
  availabilityValidator,
  categoryValidator,
  conditionValidator,
  eventTypeValidator,
  loanStatusValidator,
  roleValidator,
} from "../../convex/schema";
import {
  AVAILABILITY_STATUSES,
  LOAN_STATUSES,
  NOTIFICATION_EVENT_TYPES,
  ROLES,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
} from "../../convex/lib/domain";

type LiteralUnion = { members: { value: unknown }[] };
const values = (validator: LiteralUnion) => validator.members.map((m) => m.value);

describe("schema validators stay in sync with domain constants", () => {
  it.each([
    ["roles", roleValidator, ROLES],
    ["categories", categoryValidator, TOOL_CATEGORIES],
    ["conditions", conditionValidator, TOOL_CONDITIONS],
    ["availability", availabilityValidator, AVAILABILITY_STATUSES],
    ["loan statuses", loanStatusValidator, LOAN_STATUSES],
    ["event types", eventTypeValidator, NOTIFICATION_EVENT_TYPES],
  ] as const)("%s", (_name, validator, constants) => {
    expect(values(validator as unknown as LiteralUnion)).toEqual([...constants]);
  });
});
