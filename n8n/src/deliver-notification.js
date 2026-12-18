// Composes the email for the event and delivers it (Resend or mock).
const { event, duplicate, previousProvider } = $input.first().json;
if (duplicate) {
  return [{ json: { status: 'sent', provider: previousProvider, eventId: event.eventId, duplicate: true } }];
}

const name = event.recipient.firstName || 'there';
const tool = event.loan.toolName;
const dates = event.loan.startDate === event.loan.endDate
  ? event.loan.startDate
  : `${event.loan.startDate} to ${event.loan.endDate}`;
const link = event.loan.url;

const TEMPLATES = {
  borrow_request_created: [
    `New request to borrow your ${tool}`,
    `Hi ${name},\n\nA neighbor would like to borrow your ${tool} for ${dates}.\nApprove or decline it here: ${link}\n\n— LendLoop`,
  ],
  borrow_request_approved: [
    `Your request for the ${tool} was approved`,
    `Hi ${name},\n\nGood news: your request to borrow the ${tool} for ${dates} was approved.\nDetails: ${link}\n\n— LendLoop`,
  ],
  borrow_request_declined: [
    `Your request for the ${tool} was declined`,
    `Hi ${name},\n\nUnfortunately your request to borrow the ${tool} for ${dates} was declined.\nYou can browse other tools on LendLoop.\n\n— LendLoop`,
  ],
  loan_returned: [
    `Return confirmed: ${tool}`,
    `Hi ${name},\n\nThe owner confirmed you returned the ${tool}. Thanks for being a great neighbor!\n\n— LendLoop`,
  ],
};
const [subject, text] = TEMPLATES[event.eventType];

const result = await deliverEmail(this.helpers, {
  to: event.recipient.email,
  subject,
  text,
  idempotencyKey: event.eventId,
});

if (result.status === 'sent') {
  const store = $getWorkflowStaticData('global');
  store.sentEvents = store.sentEvents || {};
  store.sentEvents[event.eventId] = result.provider;
  const keys = Object.keys(store.sentEvents);
  if (keys.length > 2000) delete store.sentEvents[keys[0]]; // bounded memory
}

return [{ json: { ...result, eventId: event.eventId, eventType: event.eventType } }];
