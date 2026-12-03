import { classifyDecline } from "../declines";
import { interpretAdvice, networkLimit } from "./network";
import { bestRetryTime, localParts, nextAllowedTime, paydayScore, zonedToUtc } from "./time";
import type { ActionKind, Alternative, Channel, Check, Decision, DecisionContext, RiskFactor } from "./types";

// The recovery decision engine.
//
// Every step a sequence wants to run (retry, reminder, final notice, end of
// sequence) goes through decide() first. It runs the checks in a fixed
// order, records the result of each one, scores the risk and decides
// whether the step may run on its own or must wait for the owner.
//
// Order matters:
//   1. Is there still money to collect?          (stop)
//   2. Is it safe to touch this customer at all?  (hold for disputes)
//   3. Hard rules: card networks, regulation, consent, caps  (never overridden)
//   4. Best action for this decline type          (retry, update link, auth link)
//   5. Best time                                  (payday, quiet hours, issuer wait)
//   6. Risk score and owner approval
//
// Hard rules can only make an action safer. Owner approval can only be
// requested for actions that are allowed by the hard rules.

export const ENGINE_VERSION = "2026.12.1";

/** Local hour for charges. Overnight bank batches have settled by then. */
const RETRY_HOUR = 9;

const RISK_RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;
const fmtUsd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export function decide(ctx: DecisionContext): Decision {
  const { now, step, invoice, customer, card, history, merchant, subscription } = ctx;
  const policy = merchant.policy;
  const info = classifyDecline(invoice.declineCode);
  const advice = interpretAdvice(card.brand, invoice.networkAdvice);

  const checks: Check[] = [];
  const approval: string[] = [];
  const factors: RiskFactor[] = [];
  const check = (id: string, label: string, status: Check["status"], detail: string) => checks.push({ id, label, status, detail });
  const risk = (label: string, points: number) => factors.push({ label, points });

  let confidence = info.category === "UNKNOWN" ? 0.5 : 0.92;
  if (invoice.networkAdvice) confidence = Math.min(0.98, confidence + 0.04);

  const finish = (action: ActionKind, o: { summary: string; channel?: Channel; runAt?: Date; endAction?: Decision["endAction"]; approveLabel?: string }): Decision => {
    // Risk factors that apply to any action on this customer
    if (info.category === "FRAUD") risk("Card reported lost, stolen or fraudulent", 30);
    if (info.category === "UNKNOWN") risk("Decline code not recognised", 15);
    if (customer.tenureMonths < 1 && (info.category === "FRAUD" || info.category === "UNKNOWN")) risk("Brand new customer", 10);

    const score = Math.min(100, factors.reduce((s, f) => s + f.points, 0));
    const level = score >= 75 ? "critical" : score >= 50 ? "high" : score >= 25 ? "medium" : "low";

    // Only actions that change something for the customer can need approval.
    // stop / defer / skip_step are always safe. A hold needs a person only
    // when something specific (a dispute) asked for one.
    const executable = ["retry", "message", "card_update_link", "auth_link", "end_sequence"].includes(action) || (action === "hold" && approval.length > 0);
    const reasons = [...approval];
    if (executable && step.source === "sequence") {
      if (RISK_RANK[level] >= RISK_RANK[policy.approvalFromRisk] && !reasons.length) reasons.push(`Risk score ${score} is ${level}, which is at or above your review level (${policy.approvalFromRisk}).`);
      if (confidence < policy.minConfidence) reasons.push(`The engine is only ${Math.round(confidence * 100)}% confident in this decision.`);
    }
    const requiresApproval = executable && step.source === "sequence" && reasons.length > 0;

    return {
      version: ENGINE_VERSION,
      decidedAt: now.toISOString(),
      proposed: { kind: step.kind, label: step.label, source: step.source },
      action,
      channel: o.channel,
      runAt: (o.runAt ?? now).toISOString(),
      endAction: o.endAction,
      summary: o.summary,
      category: info.category,
      checks,
      risk: { score, level, factors },
      confidence: Math.round(confidence * 100) / 100,
      requiresApproval,
      approvalReasons: requiresApproval ? reasons : [],
      alternatives: alternativesFor(action, step.label, o.endAction),
      approveLabel: o.approveLabel ?? approveLabelFor(action, invoice.amountUsd, o.channel, o.endAction),
    };
  };

  /* 1. Is there still money to collect? */
  if (invoice.status !== "open") {
    check("invoice_open", "Invoice still unpaid", "fail", `The invoice is ${invoice.status}, so there is nothing to collect.`);
    return finish("stop", { summary: `Nothing to do. The invoice is already ${invoice.status}.` });
  }
  check("invoice_open", "Invoice still unpaid", "pass", "The invoice is open.");

  if (subscription.status === "canceled") {
    check("subscription", "Subscription still active", "fail", "The subscription was cancelled, so no further recovery is needed.");
    return finish("stop", { summary: "Nothing to do. The subscription is already cancelled." });
  }
  check("subscription", "Subscription still active", subscription.status === "cancel_at_period_end" ? "warn" : "pass",
    subscription.status === "cancel_at_period_end" ? "The customer has asked to cancel at the end of the period." : `Subscription is ${subscription.status.replace("_", " ")}.`);

  /* 2. Is it safe to contact or charge this customer at all? */
  if (customer.openDispute) {
    check("dispute", "No open dispute", "fail", "The customer has an open dispute or chargeback.");
    risk("Open dispute or chargeback", 45);
    if (policy.requireApprovalOnDispute) approval.push("This customer has an open dispute or chargeback. Charging or messaging them now could make it worse, so everything is paused until you decide.");
    return finish("hold", { summary: "Paused because the customer has an open dispute.", approveLabel: "Keep paused" });
  }
  check("dispute", "No open dispute", "pass", "No disputes or chargebacks on file.");

  /* 3. What does the decline tell us? */
  check("decline", "Decline understood", info.category === "UNKNOWN" ? "warn" : "pass", `${info.label} (${invoice.declineCode}) is a ${info.category.toLowerCase().replace("_", " ")} decline. ${info.advice}`);
  if (invoice.networkAdvice) {
    check("network_advice", "Card network advice", advice.blocked ? "fail" : advice.waitHours ? "warn" : "pass", advice.reason ?? `Advice code ${invoice.networkAdvice} has no restriction.`);
  }

  const nowParts = { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1 };
  const cardExpired = card.expYear < nowParts.y || (card.expYear === nowParts.y && card.expMonth < nowParts.m);

  if (step.kind === "retry") return decideRetry();
  if (step.kind === "end") return decideEnd();
  return decideMessage();

  /* ---------------------------------- Retry --------------------------------- */
  function decideRetry(): Decision {
    if (merchant.retryMode === "messaging_only") {
      check("retry_owner", "RetryHawk owns retries", "fail", "Messaging-only mode is on, so your billing provider handles retries.");
      return finish("skip_step", { summary: "Skipped. Your billing provider runs retries in messaging-only mode." });
    }

    // Hard rules: these change the action, they are never sent for approval.
    if (info.category === "FRAUD") {
      check("retry_allowed", "Retry allowed for this decline", "fail", "Lost, stolen and fraud declines are never retried.");
      return contactForNewCard("This card was reported lost or stolen, so we ask for a new card instead of retrying.");
    }
    if (advice.blocked) {
      check("retry_allowed", "Retry allowed for this decline", "fail", advice.reason ?? "The card network says not to retry.");
      return contactForNewCard(advice.needsNewCard ? "The issuer says new card details exist. We ask the customer to confirm them instead of retrying." : "The card network says not to retry this card, so we ask for a different one.");
    }
    if (info.category === "HARD" || cardExpired) {
      check("retry_allowed", "Retry allowed for this decline", "fail", cardExpired ? "The card on file has expired." : "Hard declines can't succeed on the same card.");
      return contactForNewCard(cardExpired ? "The card has expired, so we ask for a new one instead of retrying." : "This card can't be charged again, so we ask for a new one.");
    }
    if (info.category === "AUTH_REQUIRED") {
      check("retry_allowed", "Retry allowed for this decline", "fail", "The bank needs the customer to authenticate. A plain retry would fail again.");
      return messageAction("auth_link", "email", "The bank needs the customer to approve this payment, so we send an authentication link.");
    }
    if (customer.country === "IN" && invoice.currency === "INR" && invoice.amount > 1_500_000) {
      check("regulation", "Regional payment rules", "fail", "RBI rules need the customer to authenticate recurring charges above ₹15,000.");
      return messageAction("auth_link", "email", "Indian e-mandate rules need the customer to approve this charge, so we send an authentication link.");
    }
    check("retry_allowed", "Retry allowed for this decline", "pass", `${info.label} is usually temporary, so a retry can succeed.`);

    // Retry caps: the network limit is absolute, ours is stricter.
    const net = networkLimit(card.brand);
    if (history.retriesLast30d >= net.max) {
      check("network_limit", "Within card network retry limit", "fail", `${history.retriesLast30d} retries in ${net.windowDays} days reaches the ${card.brand} limit of ${net.max}.`);
      return contactForNewCard("The card network retry limit is reached, so we stop retrying and ask for another card.");
    }
    if (history.retriesLast30d >= policy.maxRetries30d) {
      check("retry_cap", "Within your retry limit", "fail", `${history.retriesLast30d} retries reaches your limit of ${policy.maxRetries30d} in 30 days.`);
      return contactForNewCard("Your retry limit for this card is reached, so we send a reminder instead.");
    }
    const cap = Math.min(net.max, policy.maxRetries30d);
    const nearCap = history.retriesLast30d >= Math.ceil(cap * 0.7);
    check("retry_cap", "Within retry limits", nearCap ? "warn" : "pass", `${history.retriesLast30d} of ${cap} retries used in the last 30 days.`);
    if (nearCap) risk("Close to the retry limit", 20);

    // Conflicts and signals that make a charge risky.
    if (merchant.providerRetriesEnabled) {
      check("double_retry", "No overlapping provider retries", "warn", "Your billing provider's own retries are also switched on.");
      risk("Provider retries also enabled", 25);
      approval.push("Your billing provider's own retries are switched on. Retrying here as well could charge the customer twice in a short window.");
    } else {
      check("double_retry", "No overlapping provider retries", "pass", "Only RetryHawk retries this invoice.");
    }
    valueChecks("retry");
    if (invoice.amountChangedSinceFailure) {
      check("amount_changed", "Invoice amount unchanged", "warn", "The invoice amount changed after the first failure.");
      risk("Amount changed since failure", 15);
      approval.push("The invoice amount changed after it failed (for example a plan change or proration). Confirm the new amount is right before we charge it.");
    }
    if (subscription.status === "cancel_at_period_end") {
      risk("Customer asked to cancel", 20);
      approval.push("The customer has already asked to cancel at the end of the period. Charging them again may lead to a complaint or chargeback.");
    }
    if (customer.priorFailures12m >= 3) {
      check("history", "Payment history", "warn", `${customer.priorFailures12m} failed payments in the last 12 months.`);
      risk("Repeated failures this year", 10);
    } else {
      check("history", "Payment history", "pass", customer.priorFailures12m ? `${customer.priorFailures12m} earlier failure(s) this year.` : "No earlier failures this year.");
    }
    if (card.funding === "prepaid" && invoice.declineCode === "insufficient_funds") {
      check("funding", "Card type", "warn", "Prepaid cards are topped up less predictably than bank cards.");
      risk("Prepaid card with no funds", 5);
    }

    // Timing: issuer wait, payday, quiet hours. Only for scheduled steps;
    // an owner pressing "Retry now" means now.
    let runAt = new Date(Math.max(now.getTime(), step.runAt.getTime()));
    if (advice.waitHours) {
      const earliest = new Date(invoice.failedAt.getTime() + advice.waitHours * 3_600_000);
      if (runAt < earliest) {
        runAt = earliest;
        check("issuer_wait", "Issuer waiting period", "warn", `The issuer asked us to wait ${advice.waitHours} hours after the decline.`);
      }
    }
    if (step.source === "sequence") {
      if (invoice.declineCode === "insufficient_funds" && step.smart !== false) {
        const p = localParts(runAt, customer.timezone);
        const current = paydayScore(p.y, p.m, p.d, customer.country);
        const best = bestRetryTime(runAt, customer.timezone, customer.country, 4, RETRY_HOUR);
        if (best.score >= current + 0.2 && best.at.getTime() > runAt.getTime() + 3_600_000) {
          check("payday", "Timed for payday", "warn", `Moved to a likely payday (score ${best.score} vs ${current}).`);
          runAt = best.at;
        } else {
          check("payday", "Timed for payday", "pass", `Payday score for this date is ${current}.`);
        }
      }
      let allowed = nextAllowedTime(runAt, customer.timezone, policy.quietStartHour, policy.quietEndHour);
      if (allowed.getTime() !== runAt.getTime()) {
        // Charges run at the retry hour (9am), after overnight bank batches settle.
        const p = localParts(allowed, customer.timezone);
        if (p.h < RETRY_HOUR) allowed = zonedToUtc(p.y, p.m, p.d, RETRY_HOUR, 0, customer.timezone);
      }
      check("quiet_hours", "Outside the customer's night", allowed.getTime() !== runAt.getTime() ? "warn" : "pass",
        allowed.getTime() !== runAt.getTime() ? "That time is during the customer's night, so it moves to the morning." : "Runs during the customer's daytime.");
      runAt = allowed;
      if (runAt.getTime() > now.getTime() + 5 * 60_000) {
        return finish("defer", { runAt, summary: `Retry moved to a better time for the customer (${describeLocal(runAt, customer.timezone)}).` });
      }
    }

    return finish("retry", { summary: `Retry the charge of ${fmtUsd(invoice.amountUsd)} now.` });
  }

  /* --------------------------------- Messages -------------------------------- */
  function decideMessage(): Decision {
    const wanted: Channel = step.kind === "final" ? "email" : (step.kind as Channel);
    if (customer.doNotContact) {
      check("contact", "Customer can be contacted", "fail", "This customer asked not to be contacted.");
      return finish("skip_step", { summary: "Skipped. The customer asked not to be contacted." });
    }
    if (history.messagesSent >= policy.maxMessages) {
      check("message_cap", "Within message limit", "fail", `${history.messagesSent} reminders already sent, your limit is ${policy.maxMessages}.`);
      return finish("skip_step", { summary: "Skipped. This customer has already had the maximum number of reminders." });
    }
    check("message_cap", "Within message limit", "pass", `${history.messagesSent} of ${policy.maxMessages} reminders sent.`);

    let channel = wanted;
    if (!customer.consent[channel]) {
      if (channel !== "email" && customer.consent.email) {
        check("consent", "Consent for this channel", "warn", `No ${channel.toUpperCase()} consent on file, so this goes by email instead.`);
        channel = "email";
      } else {
        check("consent", "Consent for this channel", "fail", `No consent to contact this customer by ${channel}.`);
        return finish("skip_step", { summary: `Skipped. No consent to contact this customer by ${channel}.` });
      }
    } else {
      check("consent", "Consent for this channel", "pass", `Consent recorded for ${channel}.`);
    }

    const kind: ActionKind = info.category === "AUTH_REQUIRED" ? "auth_link" : info.category === "HARD" || info.category === "FRAUD" || cardExpired || advice.blocked ? "card_update_link" : "message";
    if (info.category === "FRAUD" && invoice.amountUsd >= policy.highValueUsd) {
      approval.push(`This card was reported lost or stolen and the invoice is ${fmtUsd(invoice.amountUsd)}. Check the account is genuine before we ask for a new card.`);
    }
    if (subscription.status === "cancel_at_period_end") risk("Customer asked to cancel", 10);

    let runAt = new Date(Math.max(now.getTime(), step.runAt.getTime()));
    if (step.source === "sequence") {
      const allowed = nextAllowedTime(runAt, customer.timezone, policy.quietStartHour, policy.quietEndHour);
      check("quiet_hours", "Outside the customer's night", allowed.getTime() !== runAt.getTime() ? "warn" : "pass",
        allowed.getTime() !== runAt.getTime() ? "That time is during the customer's night, so it moves to the morning." : "Sends during the customer's daytime.");
      runAt = allowed;
      if (runAt.getTime() > now.getTime() + 5 * 60_000) {
        return finish("defer", { runAt, channel, summary: `Message moved to ${describeLocal(runAt, customer.timezone)} so it doesn't arrive at night.` });
      }
    }
    const what = kind === "auth_link" ? "an authentication link" : kind === "card_update_link" ? "a card update link" : "a reminder";
    return finish(kind, { channel, summary: `Send ${what} by ${channel === "sms" ? "SMS" : channel === "whatsapp" ? "WhatsApp" : "email"}.` });
  }

  /* ---------------------------------- End ----------------------------------- */
  function decideEnd(): Decision {
    const endAction = subscription.endAction;
    const verb = endAction === "cancel" ? "cancel the subscription" : endAction === "pause" ? "pause the subscription" : "mark the invoice uncollectible";
    check("end_action", "End action", endAction === "cancel" ? "warn" : "pass", `When recovery ends we ${verb}.`);
    if (endAction === "cancel") {
      risk("Cancels a paying customer", 20);
      if (policy.requireApprovalToCancel) {
        if (customer.ltvUsd >= policy.ltvProtectUsd) approval.push(`This customer has paid ${fmtUsd(customer.ltvUsd)} over their lifetime, above your protection level of ${fmtUsd(policy.ltvProtectUsd)}.`);
        if (customer.tenureMonths >= 24) approval.push(`This customer has been with you for ${Math.floor(customer.tenureMonths / 12)} years.`);
      }
    }
    valueChecks("end");
    if (history.retriesLast30d === 0 && history.messagesSent === 0) {
      check("attempted", "Recovery was attempted", "fail", "No retry or reminder has reached this customer.");
      approval.push("No retry or reminder has reached this customer yet, so ending now would give up without trying.");
    } else {
      check("attempted", "Recovery was attempted", "pass", `${history.retriesLast30d} retries and ${history.messagesSent} reminders so far.`);
    }
    return finish("end_sequence", { endAction, summary: `Recovery is finished. ${verb[0].toUpperCase() + verb.slice(1)}.` });
  }

  /* --------------------------------- Helpers --------------------------------- */
  function valueChecks(kind: "retry" | "end") {
    const high = invoice.amountUsd >= policy.highValueUsd;
    check("value", "Invoice value", high ? "warn" : "pass", `${fmtUsd(invoice.amountUsd)} against your review threshold of ${fmtUsd(policy.highValueUsd)}.`);
    if (!high) return;
    risk(invoice.amountUsd >= policy.highValueUsd * 2 ? "Very high value invoice" : "High value invoice", invoice.amountUsd >= policy.highValueUsd * 2 ? 35 : 25);
    approval.push(
      kind === "retry"
        ? `This retry would charge ${fmtUsd(invoice.amountUsd)}, above your review threshold of ${fmtUsd(policy.highValueUsd)}.`
        : `Ending recovery gives up ${fmtUsd(invoice.amountUsd)}, above your review threshold of ${fmtUsd(policy.highValueUsd)}.`,
    );
  }

  function contactForNewCard(summary: string): Decision {
    if (customer.doNotContact) return finish("hold", { summary: `${summary} The customer asked not to be contacted, so this is paused.` });
    if (info.category === "FRAUD" && invoice.amountUsd >= policy.highValueUsd) {
      approval.push(`This card was reported lost or stolen and the invoice is ${fmtUsd(invoice.amountUsd)}. Check the account is genuine before we ask for a new card.`);
    }
    return finish("card_update_link", { channel: customer.consent.email ? "email" : "sms", summary });
  }

  function messageAction(kind: ActionKind, channel: Channel, summary: string): Decision {
    if (customer.doNotContact) return finish("hold", { summary: `${summary} The customer asked not to be contacted, so this is paused.` });
    return finish(kind, { channel, summary });
  }
}

function describeLocal(d: Date, tz: string) {
  try {
    return d.toLocaleString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " local time";
  } catch {
    return d.toUTCString();
  }
}

function approveLabelFor(action: ActionKind, amountUsd: number, channel?: Channel, endAction?: Decision["endAction"]) {
  switch (action) {
    case "retry":
      return `Approve retry of ${fmtUsd(amountUsd)}`;
    case "end_sequence":
      return endAction === "cancel" ? "Approve cancellation" : endAction === "pause" ? "Approve pausing" : "Approve marking unpaid";
    case "card_update_link":
      return `Send card update ${channel === "sms" ? "SMS" : "email"}`;
    case "auth_link":
      return "Send authentication link";
    case "message":
      return "Send reminder";
    case "hold":
      return "Keep paused";
    default:
      return "Approve";
  }
}

function alternativesFor(action: ActionKind, stepLabel: string, endAction?: Decision["endAction"]): Alternative[] {
  switch (action) {
    case "retry":
      return [
        { action: "card_update_link", channel: "email", label: "Send a card update email instead", safe: true },
        { action: "defer", deferHours: 72, label: "Wait 3 days, then decide again", safe: true },
        { action: "hold", label: "Pause this payment", safe: true },
      ];
    case "end_sequence":
      return [
        { action: "defer", deferHours: 168, label: "Give them 7 more days", safe: true },
        ...(endAction === "cancel" ? [{ action: "end_sequence" as const, endAction: "pause" as const, label: "Pause the subscription instead of cancelling", safe: true }] : []),
        { action: "hold", label: "Keep the invoice open and stop reminders", safe: true },
      ];
    case "hold":
      return [
        { action: "skip_step", label: `Skip "${stepLabel}" and continue later`, safe: true },
        { action: "end_sequence", endAction: "unpaid", label: "Stop recovery and mark the invoice unpaid", safe: false },
      ];
    case "message":
    case "card_update_link":
    case "auth_link":
      return [
        { action: "skip_step", label: "Skip this message", safe: true },
        { action: "hold", label: "Pause this payment", safe: true },
      ];
    default:
      return [];
  }
}

