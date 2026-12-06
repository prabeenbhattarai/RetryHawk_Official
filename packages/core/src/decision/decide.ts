import { classifyDecline, type DeclineInfo } from "../declines";
import { interpretAdvice, networkLimit, type AdviceResult } from "./network";
import { bestRetryTime, localParts, nextAllowedTime, zonedToUtc } from "./time";
import { blendedPaydayScore, describePaydayProfile } from "./payday-profile";
import type { ActionKind, AgentMessage, AgentName, Alternative, Channel, Check, Decision, DecisionContext, RiskFactor } from "./types";

// The recovery decision council.
//
// Every step a sequence wants to run goes through decide(). Instead of one
// long function, specialist agents look at the step in turn and write what
// they find on a shared board. Each agent can add checks, raise risk, ask
// for the owner, propose an action, or veto another agent's proposal.
//
//   Ledger       Is there still money to collect?            can stop
//   Guardian     Customer safety and the rules: disputes,    can veto
//                network limits, regulation, retry caps
//   Analyst      What the decline means and what to try      proposes
//   Messenger    Channel, consent, message limits            proposes / vetoes
//   Timekeeper   Payday, quiet hours, issuer waiting periods reschedules
//   Risk officer Risk score and when the owner must decide   escalates
//   Chair        Weighs it all and makes the final call      decides
//
// Authority runs top to bottom: a Ledger stop beats everything, a Guardian
// veto beats any proposal, and the Risk officer can only escalate actions
// the rules already allow. The full exchange is kept on the decision as
// `transcript`, so every call can be explained.

export const ENGINE_VERSION = "2026.12.2";

/** Local hour for charges. Overnight bank batches have settled by then. */
const RETRY_HOUR = 9;
const RISK_RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;
const fmtUsd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** Shared working memory for one decision. */
class Board {
  readonly transcript: AgentMessage[] = [];
  readonly checks: Check[] = [];
  readonly factors: RiskFactor[] = [];
  readonly approvals: string[] = [];
  confidence: number;

  constructor(
    readonly ctx: DecisionContext,
    readonly info: DeclineInfo,
    readonly advice: AdviceResult,
  ) {
    this.confidence = info.category === "UNKNOWN" ? 0.5 : 0.92;
    if (ctx.invoice.networkAdvice) this.confidence = Math.min(0.98, this.confidence + 0.04);
  }

  say(from: AgentName, kind: AgentMessage["kind"], text: string, to: AgentMessage["to"] = "all") {
    this.transcript.push({ from, to, kind, text });
  }
  check(agent: AgentName, id: string, label: string, status: Check["status"], detail: string) {
    this.checks.push({ id, label, status, detail, agent });
  }
  risk(agent: AgentName, label: string, points: number) {
    this.factors.push({ label, points, agent });
  }
  needOwner(agent: AgentName, reason: string) {
    this.approvals.push(reason);
    this.say(agent, "request", reason, "owner");
  }
}

interface Outcome {
  action: ActionKind;
  summary: string;
  channel?: Channel;
  runAt?: Date;
  endAction?: Decision["endAction"];
  approveLabel?: string;
  by: AgentName;
}

export function decide(ctx: DecisionContext): Decision {
  const { now, step, invoice, customer, card, history, merchant, subscription } = ctx;
  const policy = merchant.policy;
  const b = new Board(ctx, classifyDecline(invoice.declineCode), interpretAdvice(card.brand, invoice.networkAdvice));
  const { info, advice } = b;
  const cardExpired = card.expYear < now.getUTCFullYear() || (card.expYear === now.getUTCFullYear() && card.expMonth < now.getUTCMonth() + 1);

  b.say("Chair", "finding", `New question: ${step.source === "manual" ? "the owner wants to" : "the sequence wants to"} run "${step.label}" (${step.kind}) for ${fmtUsd(invoice.amountUsd)}.`);

  /* ------------------------------- Ledger -------------------------------- */
  const ledger = (): Outcome | null => {
    if (invoice.status !== "open") {
      b.check("Ledger", "invoice_open", "Invoice still unpaid", "fail", `The invoice is ${invoice.status}, so there is nothing to collect.`);
      b.say("Ledger", "veto", `The invoice is already ${invoice.status}. There is nothing left to collect, so nobody needs to do anything.`);
      return { by: "Ledger", action: "stop", summary: `Nothing to do. The invoice is already ${invoice.status}.` };
    }
    b.check("Ledger", "invoice_open", "Invoice still unpaid", "pass", "The invoice is open.");
    if (subscription.status === "canceled") {
      b.check("Ledger", "subscription", "Subscription still active", "fail", "The subscription was cancelled, so no further recovery is needed.");
      b.say("Ledger", "veto", "The subscription is already cancelled. Recovery should stop.");
      return { by: "Ledger", action: "stop", summary: "Nothing to do. The subscription is already cancelled." };
    }
    const leaving = subscription.status === "cancel_at_period_end";
    b.check("Ledger", "subscription", "Subscription still active", leaving ? "warn" : "pass", leaving ? "The customer has asked to cancel at the end of the period." : `Subscription is ${subscription.status.replace("_", " ")}.`);
    b.say("Ledger", "finding", leaving ? "Money is still owed, but note the customer asked to cancel at the end of this period." : "Money is still owed on an open invoice. Over to the team.");
    return null;
  };

  /* --------------------- Guardian: customer safety ----------------------- */
  const guardianSafety = (): Outcome | null => {
    if (customer.openDispute) {
      b.check("Guardian", "dispute", "No open dispute", "fail", "The customer has an open dispute or chargeback.");
      b.risk("Guardian", "Open dispute or chargeback", 45);
      b.say("Guardian", "veto", "This customer has an open dispute. Nobody charges or messages them until the owner decides.");
      if (policy.requireApprovalOnDispute) b.needOwner("Guardian", "This customer has an open dispute or chargeback. Charging or messaging them now could make it worse, so everything is paused until you decide.");
      return { by: "Guardian", action: "hold", summary: "Paused because the customer has an open dispute.", approveLabel: "Keep paused" };
    }
    b.check("Guardian", "dispute", "No open dispute", "pass", "No disputes or chargebacks on file.");
    return null;
  };

  /* ------------------------------- Analyst ------------------------------- */
  const analystReads = () => {
    b.check("Analyst", "decline", "Decline understood", info.category === "UNKNOWN" ? "warn" : "pass", `${info.label} (${invoice.declineCode}) is a ${info.category.toLowerCase().replace("_", " ")} decline. ${info.advice}`);
    if (invoice.networkAdvice) {
      b.check("Analyst", "network_advice", "Card network advice", advice.blocked ? "fail" : advice.waitHours ? "warn" : "pass", advice.reason ?? `Advice code ${invoice.networkAdvice} has no restriction.`);
    }
    b.say(
      "Analyst",
      "finding",
      info.category === "UNKNOWN"
        ? `I don't recognise "${invoice.declineCode}". I'd treat it as soft but I'm only ${Math.round(b.confidence * 100)}% sure.`
        : `${info.label} (${invoice.declineCode}) is a ${info.category.toLowerCase().replace("_", " ")} decline. ${info.advice}`,
    );
  };

  /* ------------------------------ Messenger ------------------------------ */
  /** Asked by others when the plan changes to contacting the customer. */
  const messengerContactForNewCard = (summary: string, asker: AgentName): Outcome => {
    b.say(asker, "handoff", `${summary} Messenger, please ask the customer for a new card.`, "Messenger");
    if (customer.doNotContact) {
      b.say("Messenger", "veto", "I can't: this customer asked not to be contacted. Holding instead.", asker);
      return { by: "Messenger", action: "hold", summary: `${summary} The customer asked not to be contacted, so this is paused.` };
    }
    if (info.category === "FRAUD" && invoice.amountUsd >= policy.highValueUsd) {
      b.needOwner("Messenger", `This card was reported lost or stolen and the invoice is ${fmtUsd(invoice.amountUsd)}. Check the account is genuine before we ask for a new card.`);
    }
    const channel: Channel = customer.consent.email ? "email" : "sms";
    b.say("Messenger", "proposal", `I'll send a card update link by ${channel}.`);
    return { by: "Messenger", action: "card_update_link", channel, summary };
  };

  const messengerAuthLink = (summary: string, asker: AgentName): Outcome => {
    b.say(asker, "handoff", `${summary} Messenger, please send an authentication link.`, "Messenger");
    if (customer.doNotContact) {
      b.say("Messenger", "veto", "I can't: this customer asked not to be contacted. Holding instead.", asker);
      return { by: "Messenger", action: "hold", summary: `${summary} The customer asked not to be contacted, so this is paused.` };
    }
    b.say("Messenger", "proposal", "I'll send the authentication link by email.");
    return { by: "Messenger", action: "auth_link", channel: "email", summary };
  };

  /* ------------------------ Risk officer helpers ------------------------- */
  const riskValue = (kind: "retry" | "end") => {
    const high = invoice.amountUsd >= policy.highValueUsd;
    b.check("Risk officer", "value", "Invoice value", high ? "warn" : "pass", `${fmtUsd(invoice.amountUsd)} against your review threshold of ${fmtUsd(policy.highValueUsd)}.`);
    if (!high) return;
    const veryHigh = invoice.amountUsd >= policy.highValueUsd * 2;
    b.risk("Risk officer", veryHigh ? "Very high value invoice" : "High value invoice", veryHigh ? 35 : 25);
    b.needOwner(
      "Risk officer",
      kind === "retry"
        ? `This retry would charge ${fmtUsd(invoice.amountUsd)}, above your review threshold of ${fmtUsd(policy.highValueUsd)}.`
        : `Ending recovery gives up ${fmtUsd(invoice.amountUsd)}, above your review threshold of ${fmtUsd(policy.highValueUsd)}.`,
    );
  };

  /* --------------------------- Retry discussion -------------------------- */
  const retryDiscussion = (): Outcome => {
    if (merchant.retryMode === "messaging_only") {
      b.check("Guardian", "retry_owner", "RetryHawk owns retries", "fail", "Messaging-only mode is on, so your billing provider handles retries.");
      b.say("Guardian", "veto", "Retries are off in messaging-only mode. The billing provider handles them, so this step is skipped.");
      return { by: "Guardian", action: "skip_step", summary: "Skipped. Your billing provider runs retries in messaging-only mode." };
    }

    // Analyst proposes; Guardian may veto on hard rules.
    b.say("Analyst", "proposal", "I propose retrying the charge.");
    if (info.category === "FRAUD") {
      b.check("Guardian", "retry_allowed", "Retry allowed for this decline", "fail", "Lost, stolen and fraud declines are never retried.");
      b.say("Guardian", "veto", "No. Lost, stolen and fraud declines are never retried.", "Analyst");
      return messengerContactForNewCard("This card was reported lost or stolen, so we ask for a new card instead of retrying.", "Guardian");
    }
    if (advice.blocked) {
      b.check("Guardian", "retry_allowed", "Retry allowed for this decline", "fail", advice.reason ?? "The card network says not to retry.");
      b.say("Guardian", "veto", `No. ${advice.reason ?? "The card network says not to retry."}`, "Analyst");
      return messengerContactForNewCard(advice.needsNewCard ? "The issuer says new card details exist. We ask the customer to confirm them instead of retrying." : "The card network says not to retry this card, so we ask for a different one.", "Guardian");
    }
    if (info.category === "HARD" || cardExpired) {
      b.check("Guardian", "retry_allowed", "Retry allowed for this decline", "fail", cardExpired ? "The card on file has expired." : "Hard declines can't succeed on the same card.");
      b.say("Guardian", "veto", cardExpired ? "No. The card on file has expired, a retry can't work." : "No. A hard decline can't succeed on the same card.", "Analyst");
      return messengerContactForNewCard(cardExpired ? "The card has expired, so we ask for a new one instead of retrying." : "This card can't be charged again, so we ask for a new one.", "Guardian");
    }
    if (info.category === "AUTH_REQUIRED") {
      b.check("Guardian", "retry_allowed", "Retry allowed for this decline", "fail", "The bank needs the customer to authenticate. A plain retry would fail again.");
      b.say("Guardian", "veto", "No. The bank needs the customer to authenticate first.", "Analyst");
      return messengerAuthLink("The bank needs the customer to approve this payment, so we send an authentication link.", "Guardian");
    }
    if (customer.country === "IN" && invoice.currency === "INR" && invoice.amount > 1_500_000) {
      b.check("Guardian", "regulation", "Regional payment rules", "fail", "RBI rules need the customer to authenticate recurring charges above ₹15,000.");
      b.say("Guardian", "veto", "No. Indian e-mandate rules need the customer to approve charges this large.", "Analyst");
      return messengerAuthLink("Indian e-mandate rules need the customer to approve this charge, so we send an authentication link.", "Guardian");
    }
    b.check("Guardian", "retry_allowed", "Retry allowed for this decline", "pass", `${info.label} is usually temporary, so a retry can succeed.`);

    // Guardian: retry limits
    const net = networkLimit(card.brand);
    if (history.retriesLast30d >= net.max) {
      b.check("Guardian", "network_limit", "Within card network retry limit", "fail", `${history.retriesLast30d} retries in ${net.windowDays} days reaches the ${card.brand} limit of ${net.max}.`);
      b.say("Guardian", "veto", `No more retries: ${card.brand} allows ${net.max} in ${net.windowDays} days and we've used ${history.retriesLast30d}.`, "Analyst");
      return messengerContactForNewCard("The card network retry limit is reached, so we stop retrying and ask for another card.", "Guardian");
    }
    if (history.retriesLast30d >= policy.maxRetries30d) {
      b.check("Guardian", "retry_cap", "Within your retry limit", "fail", `${history.retriesLast30d} retries reaches your limit of ${policy.maxRetries30d} in 30 days.`);
      b.say("Guardian", "veto", `No more retries: that's your limit of ${policy.maxRetries30d} in 30 days.`, "Analyst");
      return messengerContactForNewCard("Your retry limit for this card is reached, so we send a reminder instead.", "Guardian");
    }
    const cap = Math.min(net.max, policy.maxRetries30d);
    const nearCap = history.retriesLast30d >= Math.ceil(cap * 0.7);
    b.check("Guardian", "retry_cap", "Within retry limits", nearCap ? "warn" : "pass", `${history.retriesLast30d} of ${cap} retries used in the last 30 days.`);
    if (nearCap) b.risk("Guardian", "Close to the retry limit", 20);
    b.say("Guardian", "finding", nearCap ? `Allowed, but we're close to the limit (${history.retriesLast30d} of ${cap}).` : `Allowed. ${history.retriesLast30d} of ${cap} retries used this month.`, "Analyst");

    // Risk officer: is this charge risky?
    if (merchant.providerRetriesEnabled) {
      b.check("Risk officer", "double_retry", "No overlapping provider retries", "warn", "Your billing provider's own retries are also switched on.");
      b.risk("Risk officer", "Provider retries also enabled", 25);
      b.needOwner("Risk officer", "Your billing provider's own retries are switched on. Retrying here as well could charge the customer twice in a short window.");
    } else {
      b.check("Risk officer", "double_retry", "No overlapping provider retries", "pass", "Only RetryHawk retries this invoice.");
    }
    riskValue("retry");
    if (invoice.amountChangedSinceFailure) {
      b.check("Risk officer", "amount_changed", "Invoice amount unchanged", "warn", "The invoice amount changed after the first failure.");
      b.risk("Risk officer", "Amount changed since failure", 15);
      b.needOwner("Risk officer", "The invoice amount changed after it failed (for example a plan change or proration). Confirm the new amount is right before we charge it.");
    }
    if (subscription.status === "cancel_at_period_end") {
      b.risk("Risk officer", "Customer asked to cancel", 20);
      b.needOwner("Risk officer", "The customer has already asked to cancel at the end of the period. Charging them again may lead to a complaint or chargeback.");
    }
    if (customer.priorFailures12m >= 3) {
      b.check("Risk officer", "history", "Payment history", "warn", `${customer.priorFailures12m} failed payments in the last 12 months.`);
      b.risk("Risk officer", "Repeated failures this year", 10);
    } else {
      b.check("Risk officer", "history", "Payment history", "pass", customer.priorFailures12m ? `${customer.priorFailures12m} earlier failure(s) this year.` : "No earlier failures this year.");
    }
    if (card.funding === "prepaid" && invoice.declineCode === "insufficient_funds") {
      b.check("Risk officer", "funding", "Card type", "warn", "Prepaid cards are topped up less predictably than bank cards.");
      b.risk("Risk officer", "Prepaid card with no funds", 5);
    }

    // Timekeeper: when?
    let runAt = new Date(Math.max(now.getTime(), step.runAt.getTime()));
    if (advice.waitHours) {
      const earliest = new Date(invoice.failedAt.getTime() + advice.waitHours * 3_600_000);
      if (runAt < earliest) {
        runAt = earliest;
        b.check("Timekeeper", "issuer_wait", "Issuer waiting period", "warn", `The issuer asked us to wait ${advice.waitHours} hours after the decline.`);
        b.say("Timekeeper", "finding", `The issuer asked us to wait ${advice.waitHours} hours after the decline, so not before ${describeLocal(runAt, customer.timezone)}.`);
      }
    }
    if (step.source === "sequence") {
      if (invoice.declineCode === "insufficient_funds" && step.smart !== false) {
        // The customer's own history (when there's enough) blended with their country's pattern.
        const profile = customer.paydayProfile ?? null;
        const score = (y: number, m: number, d: number) => blendedPaydayScore(y, m, d, customer.country, profile).score;
        const personal = !!profile && profile.weight >= 0.5;
        const source = personal ? `this customer's payment history (${describePaydayProfile(profile!)})` : `common paydays in ${customer.country}`;
        const p = localParts(runAt, customer.timezone);
        const current = score(p.y, p.m, p.d);
        const best = bestRetryTime(runAt, customer.timezone, customer.country, 4, RETRY_HOUR, score);
        if (best.score >= current + 0.2 && best.at.getTime() > runAt.getTime() + 3_600_000) {
          b.check("Timekeeper", "payday", "Timed for payday", "warn", `Moved to a likely payday from ${source} (score ${best.score} vs ${current}).`);
          b.say("Timekeeper", "proposal", `The money probably isn't there yet. Based on ${source}, ${describeLocal(best.at, customer.timezone)} looks better (${best.score} vs ${current} today).`);
          runAt = best.at;
        } else {
          b.check("Timekeeper", "payday", "Timed for payday", "pass", `Payday score for this date is ${current}, from ${source}.`);
        }
      }
      let allowed = nextAllowedTime(runAt, customer.timezone, policy.quietStartHour, policy.quietEndHour);
      if (allowed.getTime() !== runAt.getTime()) {
        const p = localParts(allowed, customer.timezone);
        if (p.h < RETRY_HOUR) allowed = zonedToUtc(p.y, p.m, p.d, RETRY_HOUR, 0, customer.timezone);
      }
      const moved = allowed.getTime() !== runAt.getTime();
      b.check("Timekeeper", "quiet_hours", "Outside the customer's night", moved ? "warn" : "pass", moved ? "That time is during the customer's night, so it moves to the morning." : "Runs during the customer's daytime.");
      if (moved) b.say("Timekeeper", "proposal", `That's the middle of the customer's night. Morning is better: ${describeLocal(allowed, customer.timezone)}.`);
      runAt = allowed;
      if (runAt.getTime() > now.getTime() + 5 * 60_000) {
        return { by: "Timekeeper", action: "defer", runAt, summary: `Retry moved to a better time for the customer (${describeLocal(runAt, customer.timezone)}).` };
      }
    }
    b.say("Timekeeper", "finding", "Now is a good time.");
    return { by: "Analyst", action: "retry", summary: `Retry the charge of ${fmtUsd(invoice.amountUsd)} now.` };
  };

  /* -------------------------- Message discussion ------------------------- */
  const messageDiscussion = (): Outcome => {
    const wanted: Channel = step.kind === "final" ? "email" : (step.kind as Channel);
    if (customer.doNotContact) {
      b.check("Messenger", "contact", "Customer can be contacted", "fail", "This customer asked not to be contacted.");
      b.say("Messenger", "veto", "This customer asked not to be contacted. Skipping the message.");
      return { by: "Messenger", action: "skip_step", summary: "Skipped. The customer asked not to be contacted." };
    }
    if (history.messagesSent >= policy.maxMessages) {
      b.check("Messenger", "message_cap", "Within message limit", "fail", `${history.messagesSent} reminders already sent, your limit is ${policy.maxMessages}.`);
      b.say("Messenger", "veto", `That would be one reminder too many (${history.messagesSent} sent, limit ${policy.maxMessages}). Skipping.`);
      return { by: "Messenger", action: "skip_step", summary: "Skipped. This customer has already had the maximum number of reminders." };
    }
    b.check("Messenger", "message_cap", "Within message limit", "pass", `${history.messagesSent} of ${policy.maxMessages} reminders sent.`);

    let channel = wanted;
    if (!customer.consent[channel]) {
      if (channel !== "email" && customer.consent.email) {
        b.check("Messenger", "consent", "Consent for this channel", "warn", `No ${channel.toUpperCase()} consent on file, so this goes by email instead.`);
        b.say("Messenger", "finding", `No ${channel === "sms" ? "SMS" : "WhatsApp"} consent on file. Switching to email.`);
        channel = "email";
      } else {
        b.check("Messenger", "consent", "Consent for this channel", "fail", `No consent to contact this customer by ${channel}.`);
        b.say("Messenger", "veto", `No consent to contact this customer by ${channel}. Skipping.`);
        return { by: "Messenger", action: "skip_step", summary: `Skipped. No consent to contact this customer by ${channel}.` };
      }
    } else {
      b.check("Messenger", "consent", "Consent for this channel", "pass", `Consent recorded for ${channel}.`);
    }

    const kind: ActionKind = info.category === "AUTH_REQUIRED" ? "auth_link" : info.category === "HARD" || info.category === "FRAUD" || cardExpired || advice.blocked ? "card_update_link" : "message";
    if (kind !== "message") b.say("Analyst", "finding", kind === "auth_link" ? "This needs an authentication link, not a plain reminder." : "A reminder alone won't fix this card. Make it a card update request.", "Messenger");
    if (info.category === "FRAUD" && invoice.amountUsd >= policy.highValueUsd) {
      b.needOwner("Messenger", `This card was reported lost or stolen and the invoice is ${fmtUsd(invoice.amountUsd)}. Check the account is genuine before we ask for a new card.`);
    }
    if (subscription.status === "cancel_at_period_end") b.risk("Risk officer", "Customer asked to cancel", 10);

    let runAt = new Date(Math.max(now.getTime(), step.runAt.getTime()));
    if (step.source === "sequence") {
      const allowed = nextAllowedTime(runAt, customer.timezone, policy.quietStartHour, policy.quietEndHour);
      const moved = allowed.getTime() !== runAt.getTime();
      b.check("Timekeeper", "quiet_hours", "Outside the customer's night", moved ? "warn" : "pass", moved ? "That time is during the customer's night, so it moves to the morning." : "Sends during the customer's daytime.");
      if (moved) b.say("Timekeeper", "proposal", `Not at night. Send at ${describeLocal(allowed, customer.timezone)} instead.`, "Messenger");
      runAt = allowed;
      if (runAt.getTime() > now.getTime() + 5 * 60_000) {
        return { by: "Timekeeper", action: "defer", runAt, channel, summary: `Message moved to ${describeLocal(runAt, customer.timezone)} so it doesn't arrive at night.` };
      }
    }
    const what = kind === "auth_link" ? "an authentication link" : kind === "card_update_link" ? "a card update link" : "a reminder";
    const via = channel === "sms" ? "SMS" : channel === "whatsapp" ? "WhatsApp" : "email";
    b.say("Messenger", "proposal", `I'll send ${what} by ${via}.`);
    return { by: "Messenger", action: kind, channel, summary: `Send ${what} by ${via}.` };
  };

  /* ---------------------------- End discussion --------------------------- */
  const endDiscussion = (): Outcome => {
    const endAction = subscription.endAction;
    const verb = endAction === "cancel" ? "cancel the subscription" : endAction === "pause" ? "pause the subscription" : "mark the invoice uncollectible";
    b.check("Risk officer", "end_action", "End action", endAction === "cancel" ? "warn" : "pass", `When recovery ends we ${verb}.`);
    b.say("Ledger", "finding", `No steps are left. The plan says to ${verb}.`);
    if (endAction === "cancel") {
      b.risk("Risk officer", "Cancels a paying customer", 20);
      if (policy.requireApprovalToCancel) {
        if (customer.ltvUsd >= policy.ltvProtectUsd) b.needOwner("Risk officer", `This customer has paid ${fmtUsd(customer.ltvUsd)} over their lifetime, above your protection level of ${fmtUsd(policy.ltvProtectUsd)}.`);
        if (customer.tenureMonths >= 24) b.needOwner("Risk officer", `This customer has been with you for ${Math.floor(customer.tenureMonths / 12)} years.`);
      }
    }
    riskValue("end");
    if (history.retriesLast30d === 0 && history.messagesSent === 0) {
      b.check("Guardian", "attempted", "Recovery was attempted", "fail", "No retry or reminder has reached this customer.");
      b.needOwner("Guardian", "No retry or reminder has reached this customer yet, so ending now would give up without trying.");
    } else {
      b.check("Guardian", "attempted", "Recovery was attempted", "pass", `${history.retriesLast30d} retries and ${history.messagesSent} reminders so far.`);
    }
    return { by: "Ledger", action: "end_sequence", endAction, summary: `Recovery is finished. ${verb[0].toUpperCase() + verb.slice(1)}.` };
  };

  /* -------------------------------- Chair -------------------------------- */
  const chair = (o: Outcome): Decision => {
    if (info.category === "FRAUD") b.risk("Risk officer", "Card reported lost, stolen or fraudulent", 30);
    if (info.category === "UNKNOWN") b.risk("Risk officer", "Decline code not recognised", 15);
    if (customer.tenureMonths < 1 && (info.category === "FRAUD" || info.category === "UNKNOWN")) b.risk("Risk officer", "Brand new customer", 10);

    const score = Math.min(100, b.factors.reduce((s, f) => s + f.points, 0));
    const level = score >= 75 ? "critical" : score >= 50 ? "high" : score >= 25 ? "medium" : "low";
    // Only actions that change something for the customer can need approval.
    // stop / defer / skip_step are always safe. A hold needs a person only
    // when an agent specifically asked for one (a dispute).
    const executable = ["retry", "message", "card_update_link", "auth_link", "end_sequence"].includes(o.action) || (o.action === "hold" && b.approvals.length > 0);
    const reasons = [...b.approvals];
    if (executable && step.source === "sequence") {
      if (RISK_RANK[level] >= RISK_RANK[policy.approvalFromRisk] && !reasons.length) reasons.push(`Risk score ${score} is ${level}, which is at or above your review level (${policy.approvalFromRisk}).`);
      if (b.confidence < policy.minConfidence) reasons.push(`The engine is only ${Math.round(b.confidence * 100)}% confident in this decision.`);
    }
    const requiresApproval = executable && step.source === "sequence" && reasons.length > 0;
    if (score > 0 || requiresApproval) b.say("Risk officer", "finding", `Risk score ${score} (${level})${b.factors.length ? `: ${b.factors.map((f) => `${f.label.toLowerCase()} +${f.points}`).join(", ")}` : ""}.`, "Chair");
    if (step.source === "manual" && executable) b.say("Chair", "finding", "The owner asked for this directly, so no approval is needed. The hard rules still applied.");

    const approveLabel = o.approveLabel ?? approveLabelFor(o.action, invoice.amountUsd, o.channel, o.endAction);
    b.say("Chair", "decision", requiresApproval ? `Decision: "${approveLabel}" needs the owner first. ${reasons.length > 1 ? `${reasons.length} reasons` : "Reason"} given above.` : `Decision: ${o.summary}`, requiresApproval ? "owner" : "all");

    return {
      version: ENGINE_VERSION,
      decidedAt: now.toISOString(),
      proposed: { kind: step.kind, label: step.label, source: step.source },
      action: o.action,
      channel: o.channel,
      runAt: (o.runAt ?? now).toISOString(),
      endAction: o.endAction,
      summary: o.summary,
      category: info.category,
      checks: b.checks,
      risk: { score, level, factors: b.factors },
      confidence: Math.round(b.confidence * 100) / 100,
      requiresApproval,
      approvalReasons: requiresApproval ? reasons : [],
      alternatives: alternativesFor(o.action, step.label, o.endAction),
      approveLabel,
      decidedBy: o.by,
      transcript: b.transcript,
    };
  };

  // Run the council in order of authority.
  const stopped = ledger() ?? guardianSafety();
  if (stopped) return chair(stopped);
  analystReads();
  if (step.kind === "retry") return chair(retryDiscussion());
  if (step.kind === "end") return chair(endDiscussion());
  return chair(messageDiscussion());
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
