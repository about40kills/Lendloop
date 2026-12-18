// Turns an Error Trigger payload into a minimal, sanitised report for Convex.
// Never forwards input data, headers or secrets — only names, IDs and a
// truncated error message.
const e = $input.first().json;
const message = String(
  (e.execution && e.execution.error && e.execution.error.message) ||
  (e.trigger && e.trigger.error && e.trigger.error.message) ||
  'Unknown error',
)
  .replace(/https?:\/\/\S+/g, '[url]')
  .replace(/[a-f0-9]{32,}/gi, '[redacted]')
  .slice(0, 300);

const report = {
  workflowName: String((e.workflow && e.workflow.name) || 'unknown').slice(0, 200),
  executionId: e.execution && e.execution.id ? String(e.execution.id) : undefined,
  errorSummary: message,
  failedAt: new Date().toISOString(),
};
return [{ json: { ...signedConvexRequest(report), report } }];
