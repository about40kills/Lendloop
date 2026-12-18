#!/usr/bin/env node
/**
 * Generates n8n/workflows/*.json from the Code-node sources in n8n/src.
 *   node n8n/build-workflows.mjs
 *
 * Keeping the JavaScript in .js files makes it reviewable and diffable; the
 * exported workflows contain NO secrets — every secret is read from the n8n
 * container's environment ($env) at runtime.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const src = (name) => readFileSync(join(here, "src", name), "utf8");
const shared = src("shared.js");
const code = (name) => `${shared}\n${src(name)}`;

/** Stable UUID-shaped ids so regenerated files produce clean diffs. */
const uuid = (seed) => {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export const IDS = {
  notify: "LendLoopNotify01",
  overdue: "LendLoopOverdue1",
  errors: "LendLoopErrors01",
};

const node = (workflow, name, type, typeVersion, position, parameters, extra = {}) => ({
  id: uuid(`${workflow}:${name}`),
  name,
  type,
  typeVersion,
  position,
  parameters,
  ...extra,
});

const signedConvexPost = (workflow, name, path, position) =>
  node(
    workflow,
    name,
    "n8n-nodes-base.httpRequest",
    4.2,
    position,
    {
      method: "POST",
      url: `={{ $env.LENDLOOP_CONVEX_SITE_URL }}${path}`,
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: "Content-Type", value: "application/json" },
          { name: "X-LendLoop-Timestamp", value: "={{ $json.timestamp }}" },
          { name: "X-LendLoop-Signature", value: "={{ $json.signature }}" },
        ],
      },
      sendBody: true,
      contentType: "raw",
      rawContentType: "application/json",
      body: "={{ $json.body }}",
      options: { timeout: 15000 },
    },
    { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 },
  );

const settings = (errorWorkflow) => ({
  executionOrder: "v1",
  saveManualExecutions: true,
  saveDataErrorExecution: "all",
  saveDataSuccessExecution: "all",
  ...(errorWorkflow ? { errorWorkflow } : {}),
});

// ---------------------------------------------------------------------------
// Workflow 1: request notification
// ---------------------------------------------------------------------------
const W1 = "notify";
const requestNotification = {
  id: IDS.notify,
  name: "LendLoop · Request notification",
  active: false,
  settings: settings(IDS.errors),
  nodes: [
    node(W1, "Webhook: LendLoop event", "n8n-nodes-base.webhook", 2.1, [0, 300], {
      httpMethod: "POST",
      path: "lendloop-notify",
      responseMode: "responseNode",
      options: {},
    }, { webhookId: uuid("webhook:lendloop-notify") }),
    node(W1, "Verify HMAC & validate", "n8n-nodes-base.code", 2, [240, 300], {
      jsCode: code("verify-notification.js"),
    }),
    node(W1, "Signature valid?", "n8n-nodes-base.if", 2.2, [480, 300], {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
        conditions: [
          {
            id: uuid("cond:valid"),
            leftValue: "={{ $json.valid }}",
            rightValue: true,
            operator: { type: "boolean", operation: "true", singleValue: true },
          },
        ],
        combinator: "and",
      },
      options: {},
    }),
    node(W1, "Compose & deliver email", "n8n-nodes-base.code", 2, [720, 200], {
      jsCode: code("deliver-notification.js"),
    }),
    node(W1, "Respond: delivery result", "n8n-nodes-base.respondToWebhook", 1.4, [960, 200], {
      respondWith: "json",
      responseBody:
        "={{ JSON.stringify({ status: $json.status, provider: $json.provider, eventId: $json.eventId, duplicate: $json.duplicate === true, errorMessage: $json.errorMessage }) }}",
      options: { responseCode: 200 },
    }),
    node(W1, "Respond: rejected", "n8n-nodes-base.respondToWebhook", 1.4, [720, 420], {
      respondWith: "json",
      responseBody: "={{ JSON.stringify({ status: 'rejected', reason: $json.reason }) }}",
      options: { responseCode: "={{ $json.httpStatus }}" },
    }),
  ],
  connections: {
    "Webhook: LendLoop event": { main: [[{ node: "Verify HMAC & validate", type: "main", index: 0 }]] },
    "Verify HMAC & validate": { main: [[{ node: "Signature valid?", type: "main", index: 0 }]] },
    "Signature valid?": {
      main: [
        [{ node: "Compose & deliver email", type: "main", index: 0 }],
        [{ node: "Respond: rejected", type: "main", index: 0 }],
      ],
    },
    "Compose & deliver email": { main: [[{ node: "Respond: delivery result", type: "main", index: 0 }]] },
  },
};

// ---------------------------------------------------------------------------
// Workflow 2: overdue reminders
// ---------------------------------------------------------------------------
const W2 = "overdue";
const overdueReminders = {
  id: IDS.overdue,
  name: "LendLoop · Overdue reminders",
  active: false,
  settings: settings(IDS.errors),
  nodes: [
    node(W2, "Daily at 09:00", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 200], {
      rule: { interval: [{ field: "days", triggerAtHour: 9 }] },
    }),
    node(W2, "Run manually", "n8n-nodes-base.manualTrigger", 1, [0, 400], {}),
    node(W2, "Sign overdue query", "n8n-nodes-base.code", 2, [240, 300], {
      jsCode: code("sign-overdue-query.js"),
    }),
    signedConvexPost(W2, "Fetch overdue loans (Convex)", "/n8n/overdue-loans", [480, 300]),
    node(W2, "One item per loan", "n8n-nodes-base.splitOut", 1, [720, 300], {
      fieldToSplitOut: "loans",
      include: "noOtherFields",
      options: {},
    }),
    node(W2, "Send reminders", "n8n-nodes-base.code", 2, [960, 300], {
      jsCode: code("send-reminders.js"),
    }),
    signedConvexPost(W2, "Write back result (Convex)", "/n8n/reminder-result", [1200, 300]),
  ],
  connections: {
    "Daily at 09:00": { main: [[{ node: "Sign overdue query", type: "main", index: 0 }]] },
    "Run manually": { main: [[{ node: "Sign overdue query", type: "main", index: 0 }]] },
    "Sign overdue query": { main: [[{ node: "Fetch overdue loans (Convex)", type: "main", index: 0 }]] },
    "Fetch overdue loans (Convex)": { main: [[{ node: "One item per loan", type: "main", index: 0 }]] },
    "One item per loan": { main: [[{ node: "Send reminders", type: "main", index: 0 }]] },
    "Send reminders": { main: [[{ node: "Write back result (Convex)", type: "main", index: 0 }]] },
  },
};

// ---------------------------------------------------------------------------
// Workflow 3: error handler
// ---------------------------------------------------------------------------
const W3 = "errors";
const errorHandler = {
  id: IDS.errors,
  name: "LendLoop · Error handler",
  active: false,
  settings: settings(null),
  nodes: [
    node(W3, "On workflow error", "n8n-nodes-base.errorTrigger", 1, [0, 300], {}),
    node(W3, "Summarize & sign", "n8n-nodes-base.code", 2, [240, 300], {
      jsCode: code("summarize-error.js"),
    }),
    signedConvexPost(W3, "Report to LendLoop (Convex)", "/n8n/workflow-error", [480, 300]),
  ],
  connections: {
    "On workflow error": { main: [[{ node: "Summarize & sign", type: "main", index: 0 }]] },
    "Summarize & sign": { main: [[{ node: "Report to LendLoop (Convex)", type: "main", index: 0 }]] },
  },
};

const out = {
  "request-notification.json": requestNotification,
  "overdue-reminders.json": overdueReminders,
  "error-handler.json": errorHandler,
};
for (const [file, workflow] of Object.entries(out)) {
  const json = JSON.stringify(workflow, null, 2);
  if (/[a-f0-9]{64}/.test(json.replace(/"id": "[^"]+"/g, ""))) {
    throw new Error(`${file} looks like it contains a secret`);
  }
  writeFileSync(join(here, "workflows", file), `${json}\n`);
  console.log(`wrote n8n/workflows/${file}`);
}
