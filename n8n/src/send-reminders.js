// Sends one reminder per overdue loan, then prepares a signed write-back
// for each. A reminder is only reported "sent" after delivery succeeded.
// Keys already delivered by this workflow are not re-sent (protects against
// a lost write-back causing a duplicate email on the next run).
const store = $getWorkflowStaticData('global');
store.sentReminders = store.sentReminders || {};

const results = [];
for (const item of $input.all()) {
  const loan = item.json;
  let outcome;
  if (store.sentReminders[loan.idempotencyKey]) {
    outcome = { status: 'sent', provider: store.sentReminders[loan.idempotencyKey], alreadyDelivered: true };
  } else {
    const days = loan.daysOverdue === 1 ? '1 day' : `${loan.daysOverdue} days`;
    outcome = await deliverEmail(this.helpers, {
      to: loan.borrower.email,
      subject: `Reminder: the ${loan.toolName} is ${days} overdue`,
      text:
        `Hi ${loan.borrower.firstName},\n\nThe ${loan.toolName} you borrowed was due back on ${loan.endDate} ` +
        `(${days} ago). Please return it to its owner and let them confirm the return in LendLoop.\n\n— LendLoop`,
      idempotencyKey: loan.idempotencyKey,
    });
    if (outcome.status === 'sent') store.sentReminders[loan.idempotencyKey] = outcome.provider;
  }

  const writeBack = signedConvexRequest({
    loanId: loan.loanId,
    period: loan.period,
    idempotencyKey: loan.idempotencyKey,
    status: outcome.status,
    provider: outcome.provider,
    errorMessage: outcome.errorMessage,
  });
  results.push({ json: { ...writeBack, summary: { idempotencyKey: loan.idempotencyKey, ...outcome } } });
}

const keys = Object.keys(store.sentReminders);
if (keys.length > 5000) keys.slice(0, keys.length - 5000).forEach((k) => delete store.sentReminders[k]);
return results;
