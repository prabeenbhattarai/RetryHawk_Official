import Link from "next/link";
import type { ReactNode } from "react";
import { CREDIT_COST, CREDIT_LABEL, FEE_WAIVER_USD_CENTS, PAID_PLANS, PLANS, TOP_UP, TRIAL, successFee, type CreditReason } from "@retryhawk/core";

// RetryHawk docs. Pricing numbers come from @retryhawk/core, so the docs always
// match what the product charges.

export interface Doc {
  slug: string;
  title: string;
  group: string;
  summary: string;
  body: ReactNode;
}

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

function H({ children }: { children: ReactNode }) {
  return <h2 className="font-display mt-10 mb-3 text-[24px] tracking-tight text-ink">{children}</h2>;
}
function P({ children }: { children: ReactNode }) {
  return <p className="my-3 text-[15px] leading-7 text-ink-2">{children}</p>;
}
function UL({ items }: { items: ReactNode[] }) {
  return (
    <ul className="my-3 space-y-2 text-[15px] leading-7 text-ink-2">
      {items.map((it, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-[11px] size-1.5 shrink-0 rounded-full bg-forest" />
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}
function Steps({ items }: { items: { t: string; d: ReactNode }[] }) {
  return (
    <ol className="my-5 space-y-4">
      {items.map((s, i) => (
        <li key={s.t} className="flex gap-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-[13px] font-semibold text-paper">{i + 1}</span>
          <div className="pt-1">
            <div className="text-[15px] font-semibold text-ink">{s.t}</div>
            <div className="mt-0.5 text-[14px] leading-6 text-ink-2">{s.d}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="my-5 overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-[14px]">
        <thead className="bg-paper-2/60 text-left text-[12px] text-muted">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="px-4 py-2.5 align-top text-ink-2">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "tip" }) {
  return <div className={`my-5 rounded-xl border px-4 py-3 text-[14px] leading-6 ${tone === "tip" ? "border-forest/25 bg-mint text-forest" : "border-line bg-paper-2/60 text-ink-2"}`}>{children}</div>;
}
const A = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link href={`/docs/${to}`} className="font-medium text-forest underline decoration-forest/30 underline-offset-2 hover:decoration-forest">
    {children}
  </Link>
);

// Worked fee examples, computed with the same function the product uses.
const ex1 = successFee(8000, "USD", PLANS.starter.feePct, FEE_WAIVER_USD_CENTS);
const ex2 = successFee(5000, "USD", PLANS.starter.feePct, ex1.waiverLeftAfter);
const ex3 = successFee(4900, "USD", PLANS.growth.feePct, 0);

export const DOCS: Doc[] = [
  {
    slug: "",
    title: "What RetryHawk does",
    group: "Start here",
    summary: "Recovers failed subscription payments for you, carefully and in the open.",
    body: (
      <>
        <P>
          Every subscription business loses money to failed card payments: not enough funds that day, an expired card, a bank asking the customer to confirm. Most of those customers still want to pay. RetryHawk gets that money back for you, without annoying the customer and without surprises for you.
        </P>
        <H>In one minute</H>
        <UL
          items={[
            <>You connect your Stripe account in a few clicks. No keys, no code.</>,
            <>RetryHawk finds every payment that failed in the last 90 days and every new one as it happens.</>,
            <>For each one it reads <b>why</b> it failed and plans the right recovery: a retry at a better moment, a friendly reminder, a secure link to update the card, or a link to confirm with the bank.</>,
            <>Before every step, a group of specialist agents checks it is still a good idea. Risky steps wait for your approval.</>,
            <>You see everything: what will happen, for which customer, when, and why, in <A to="live-activity">Live activity</A>.</>,
          ]}
        />
        <H>Free until you&apos;re sure</H>
        <P>
          Signing up, connecting Stripe, seeing the full recovery plan and the business analytics are free. RetryHawk only starts working (charging cards, contacting customers) after you choose a plan and press <b>Start recovering</b>. See <A to="pricing">Pricing</A>.
        </P>
        <Note tone="tip">New here? Follow <A to="getting-started">Getting started</A>: it takes about five minutes.</Note>
      </>
    ),
  },
  {
    slug: "getting-started",
    title: "Getting started",
    group: "Start here",
    summary: "From sign-up to your first recovered payment.",
    body: (
      <>
        <Steps
          items={[
            { t: "Create your account", d: <>Sign up with your work email or your company Google Workspace account. Personal email addresses aren&apos;t accepted, so every account belongs to a real business.</> },
            { t: "Connect Stripe", d: <>Click <b>Connect Stripe</b>. A Stripe window opens: log in, pick the account to connect, approve. RetryHawk never sees your password or card numbers, and you can disconnect at any time.</> },
            { t: "Look at the plan (free)", d: <>RetryHawk imports failed payments from the last 90 days and plans each recovery. You&apos;re in <A to="practice-mode">practice mode</A>: nothing is charged and no customer is contacted. Open <A to="live-activity">Live activity</A> to see exactly what it would do.</> },
            { t: "Set Stripe's own retries", d: <>Decide who retries payments: RetryHawk or Stripe. See <A to="stripe-retries">RetryHawk and Stripe Smart Retries</A>.</> },
            { t: "Choose a plan and start", d: <>Pick a plan on <b>Plan &amp; billing</b> ({TRIAL.days}-day free trial, {TRIAL.credits} credits), then press <b>Start recovering</b>.</> },
          ]}
        />
      </>
    ),
  },
  {
    slug: "how-it-works",
    title: "How recovery works",
    group: "How it works",
    summary: "What happens from the moment a payment fails to the moment it's recovered.",
    body: (
      <>
        <Steps
          items={[
            { t: "A payment fails", d: <>Stripe tells RetryHawk straight away. The payment appears in <b>Failed payments</b> with the reason the bank gave.</> },
            { t: "RetryHawk reads why", d: <>The decline reason decides the approach. Retrying a stolen card is pointless; waiting for payday helps when there wasn&apos;t enough money. See <A to="decline-types">Why payments fail</A>.</> },
            { t: "It plans the recovery", d: <>A sequence of steps over about three weeks: smart retries, reminders, card-update or authentication links. You can edit sequences and message templates.</> },
            { t: "Agents check each step", d: <>Just before a step runs, the agents check it is still right: is the invoice still unpaid, is it a good time for this customer, any red flags? See <A to="decisions">How decisions are made</A>.</> },
            { t: "It acts, or asks you", d: <>Safe steps run on their own. Risky ones (a large amount, an open dispute) wait in the <b>Review queue</b> for your approval.</> },
            { t: "It ends cleanly", d: <>When the customer pays, RetryHawk stops and records what worked. If nothing works by the end of the plan, it does what you chose: cancel, pause, or mark the subscription unpaid.</> },
          ]}
        />
        <Note>The engine checks for due work every 5 minutes. How much it runs per hour depends on your plan; the most valuable payments go first. See <A to="live-activity">Live activity</A>.</Note>
      </>
    ),
  },
  {
    slug: "decline-types",
    title: "Why payments fail",
    group: "How it works",
    summary: "The four kinds of decline and what RetryHawk does for each.",
    body: (
      <>
        <P>Banks return a decline code with every failed payment. RetryHawk groups them by what will actually work:</P>
        <Table
          head={["Kind", "Examples", "What RetryHawk does"]}
          rows={[
            [<b key="s">Soft</b>, "insufficient_funds, do_not_honor, processing_error", "Retries at a better time (payday, the customer's morning) and sends friendly reminders."],
            [<b key="h">Hard</b>, "expired_card, card_not_supported, incorrect_number", "No blind retries. Sends a secure link to update the card."],
            [<b key="a">Needs authentication</b>, "authentication_required (3D Secure)", "Sends a link so the customer confirms the payment with their bank."],
            [<b key="f">Fraud or stolen</b>, "lost_card, stolen_card, fraudulent", "Never retried. Asks for a new card; risky steps go to you for review."],
          ]}
        />
        <P>If the bank says to wait (for example &quot;try again after 72 hours&quot;), RetryHawk waits.</P>
      </>
    ),
  },
  {
    slug: "decisions",
    title: "How decisions are made",
    group: "How it works",
    summary: "The agents behind every step, and when you get asked.",
    body: (
      <>
        <P>Before every step, a small group of specialist agents looks at it from different angles. You can read their discussion on each payment&apos;s page.</P>
        <Table
          head={["Agent", "Looks at"]}
          rows={[
            ["Ledger", "Is the invoice still unpaid? Has the amount changed?"],
            ["Guardian", "Hard rules: disputes, do-not-contact, retry limits, never retrying fraud declines."],
            ["Analyst", "How likely this step is to work, given the decline type and history."],
            ["Timekeeper", "When: the customer's time zone, quiet hours, payday, bank waiting periods."],
            ["Messenger", "Which channel and message fit best."],
            ["Risk officer", "Whether the step is risky enough that you should decide."],
            ["Chair", "Makes the final call: go ahead, wait, try something else, or ask you."],
          ]}
        />
        <H>When you&apos;re asked</H>
        <P>Steps go to your <b>Review queue</b> when they cross your rules: a large amount, an open dispute, the invoice amount changing after it failed, or Stripe retrying the same invoice too. If you don&apos;t answer in time, RetryHawk takes the safe option.</P>
      </>
    ),
  },
  {
    slug: "timing",
    title: "Timing and paydays",
    group: "How it works",
    summary: "Why a retry runs on a Thursday morning instead of right away.",
    body: (
      <>
        <P>For &quot;insufficient funds&quot; failures, timing is everything: retrying before money arrives just fails again. RetryHawk times retries for when the money is most likely there.</P>
        <H>Country patterns</H>
        <P>From the customer&apos;s billing address (or card country) RetryHawk knows their time zone and common paydays, for example the 1st, 15th and month end in the US, fortnightly Thursdays in Australia, the last working day in the UK. Weekends count less, because banks settle on Monday.</P>
        <H>This customer&apos;s own pattern</H>
        <P>On Growth and Scale, RetryHawk also learns each customer&apos;s own pattern from their payment history: a payment that went through after a retry or by hand shows when their money really arrives. The more history, the more it counts. The payment page shows it, for example &quot;Usually has money around the 22nd&quot;.</P>
        <H>Other timing rules</H>
        <UL items={["No messages or retries at night in the customer's time zone.", "Retries run around 9am local time.", "Bank waiting periods are respected."]} />
      </>
    ),
  },
  {
    slug: "stripe-retries",
    title: "RetryHawk and Stripe Smart Retries",
    group: "How it works",
    summary: "Who should retry, and the Stripe settings to change.",
    body: (
      <>
        <P>Stripe can retry failed payments too (Smart Retries). If both retry the same invoice, a customer can be charged twice in a short window, so choose one owner.</P>
        <Table
          head={["Mode", "Stripe", "RetryHawk"]}
          rows={[
            [<b key="o">RetryHawk owns retries (recommended)</b>, "Smart Retries off", "Retries by decline reason and payday, plus reminders and links"],
            [<b key="m">Messaging only</b>, "Keeps retrying", "Never retries; sends reminders, card-update and authentication links"],
          ]}
        />
        <H>Recommended Stripe settings</H>
        <P>In your Stripe dashboard: <b>Settings → Billing → Subscriptions and emails</b>, under failed payments.</P>
        <UL items={["Smart Retries: off.", "If all retries fail: leave the subscription past due (RetryHawk applies your end action).", "Customer emails for failed card payments: off, so customers don't get two emails."]} />
        <Note>If RetryHawk notices Stripe retrying an invoice on its own, it flags it and sends its own retries to you for review instead of risking a double charge.</Note>
      </>
    ),
  },
  {
    slug: "practice-mode",
    title: "Practice mode",
    group: "Using RetryHawk",
    summary: "See everything on your real data before anything happens.",
    body: (
      <>
        <P>Every account starts in practice mode (also called dry run). RetryHawk imports your failed payments and plans every step on your real data, but runs nothing: no card is charged, no customer is contacted.</P>
        <P>When you&apos;re happy with the plan, choose a plan and press <b>Start recovering</b>. Steps that became due while practising are spread out from that moment, so nobody gets several messages at once. You can pause and go back to practice mode at any time.</P>
      </>
    ),
  },
  {
    slug: "live-activity",
    title: "Live activity",
    group: "Using RetryHawk",
    summary: "What RetryHawk is doing right now, and what comes next.",
    body: (
      <>
        <UL
          items={[
            <><b>Status</b>: practising, recovering, or paused, and when the engine checks next.</>,
            <><b>Up next</b>: every planned retry and reminder, for which customer, how much, and when.</>,
            <><b>Waiting for you</b>: steps held for your approval and when the safe option kicks in.</>,
            <><b>Just happened</b>: every webhook, decision, retry, message and recovery.</>,
          ]}
        />
        <H>Priority and hourly limits</H>
        <P>Each plan runs a number of steps per hour (Starter {PLANS.starter.stepsPerHour}, Growth {PLANS.growth.stepsPerHour}, Scale {PLANS.scale.stepsPerHour}). When more is due, the most valuable work goes first: amount multiplied by how often that kind of decline recovers, oldest first on ties. The rest waits for the next free slot; nothing is dropped. Due steps show their place in the queue (#1, #2...).</P>
      </>
    ),
  },
  {
    slug: "pricing",
    title: "Pricing, credits and fees",
    group: "Pricing",
    summary: "What's free, what you pay for, and exactly how fees are calculated.",
    body: (
      <>
        <H>Free</H>
        <P>Sign up, connect Stripe, import 90 days of failed payments, see the full recovery plan, Live activity, practice mode and business analytics (MRR, revenue, churn). No card needed.</P>
        <H>Plans</H>
        <Table
          head={["", ...PAID_PLANS.map((p) => PLANS[p].name)]}
          rows={[
            ["Price", ...PAID_PLANS.map((p) => `${usd(PLANS[p].priceCents)} / month`)],
            ["Credits each month", ...PAID_PLANS.map((p) => PLANS[p].credits.toLocaleString())],
            ["Fee on recovered payments", ...PAID_PLANS.map((p) => `${PLANS[p].feePct}%`)],
            ["Steps per hour", ...PAID_PLANS.map((p) => String(PLANS[p].stepsPerHour))],
            ["Learns each customer's payday", ...PAID_PLANS.map((p) => (PLANS[p].features.paydayLearning ? "Yes" : "No"))],
          ]}
        />
        <P>Every plan starts with a {TRIAL.days}-day free trial and {TRIAL.credits} credits. Extra credits: {TOP_UP.credits} for {usd(TOP_UP.priceCents)}. Unused plan credits roll over for one month.</P>
        <H>What uses credits</H>
        <P>Only real work. Planning, practice mode and analytics never cost credits.</P>
        <Table head={["Work", "Credits"]} rows={(Object.keys(CREDIT_COST) as CreditReason[]).map((k) => [CREDIT_LABEL[k], String(CREDIT_COST[k])])} />
        <P>A typical failed payment uses about 9 to 13 credits from failure to recovery. If credits run out, recovery pauses until you add more; planned steps wait and nothing is lost.</P>
        <H>The success fee</H>
        <UL
          items={[
            <>Charged only on payments RetryHawk recovered (a retry, reminder, card-update or authentication link led to the payment). <b>If the customer paid on their own, there&apos;s no fee.</b></>,
            <>The first {usd(FEE_WAIVER_USD_CENTS)} RetryHawk recovers for you is fee-free.</>,
            <>After that, your plan&apos;s percent of the recovered amount, converted to USD.</>,
            <>Your recovered money stays in your Stripe account. Fees are added to your next RetryHawk invoice.</>,
          ]}
        />
        <H>Worked example (Starter, {PLANS.starter.feePct}%)</H>
        <Table
          head={["Recovered", "Fee-free part", "Charged on", "Fee"]}
          rows={[
            ["$80.00 (first recovery)", usd(ex1.waived), usd(ex1.usdCents - ex1.waived), usd(ex1.feeCents)],
            ["$50.00 (second)", `${usd(ex2.waived)} (rest of the $100)`, usd(ex2.usdCents - ex2.waived), `${usd(ex2.feeCents)} (${PLANS.starter.feePct}% of ${usd(ex2.usdCents - ex2.waived)})`],
          ]}
        />
        <P>On Growth ({PLANS.growth.feePct}%), a $49.00 recovery after the fee-free allowance costs {usd(ex3.feeCents)}.</P>
        <H>Recovery guarantee</H>
        <P>If RetryHawk recovers less than your plan price in a month, that month&apos;s price comes back as a credit on your next invoice.</P>
        <Note tone="tip">The <b>Balance summary</b> page shows every recovered payment with its fee calculation, every credit spent, and every invoice. See <A to="balance-summary">Balance summary</A>.</Note>
      </>
    ),
  },
  {
    slug: "balance-summary",
    title: "Balance summary",
    group: "Pricing",
    summary: "Your statement: recovered, fees, net, credits and invoices.",
    body: (
      <>
        <UL
          items={[
            <><b>Recovered − RetryHawk fees = Net to you</b> for the period you pick.</>,
            <>Every recovered payment, how it was recovered, and the fee worked out line by line (amount, fee-free part, percent, fee).</>,
            <>Where every credit went, with a full ledger of credits in and out and the balance after each.</>,
            <>Your RetryHawk invoices and any guarantee credits, straight from Stripe.</>,
            <>A CSV export for your accountant.</>,
          ]}
        />
      </>
    ),
  },
  {
    slug: "security",
    title: "Security and your data",
    group: "Trust",
    summary: "What RetryHawk can see and do, and what it never touches.",
    body: (
      <>
        <UL
          items={[
            <><b>No card numbers.</b> Customers update cards on Stripe&apos;s own pages; card details never reach RetryHawk.</>,
            <><b>Stripe Connect.</b> You approve access in Stripe and can revoke it at any time, from RetryHawk or from your Stripe dashboard. Disconnecting stops all work for that account immediately.</>,
            <><b>Each account kept separate.</b> If you connect a different Stripe account, its data never mixes with the previous one.</>,
            <><b>Roles.</b> Owners and admins change things; viewers can only look. Only the owner manages the team, billing and the Stripe connection.</>,
            <><b>Everything logged.</b> Every action, by people and by the engine, is in the Audit log.</>,
            <><b>Practice mode first.</b> Nothing touches your customers until you start recovery.</>,
          ]}
        />
      </>
    ),
  },
  {
    slug: "glossary",
    title: "Glossary",
    group: "Trust",
    summary: "Plain meanings for the terms you'll see.",
    body: (
      <Table
        head={["Term", "Meaning"]}
        rows={[
          ["Failed payment", "A subscription invoice Stripe couldn't charge."],
          ["Decline code", "The reason the bank gave, such as insufficient_funds or expired_card."],
          ["Recovery / dunning", "Getting a failed payment paid: retries, reminders and card updates."],
          ["Sequence", "The planned steps for a failed payment, over about three weeks."],
          ["Smart retry", "A retry timed by RetryHawk for when it's most likely to succeed."],
          ["Card-update link", "A secure link to Stripe's page where the customer replaces their card."],
          ["Authentication (3D Secure)", "The bank asks the customer to confirm a payment, often in their banking app."],
          ["Practice mode / dry run", "RetryHawk plans everything but charges nothing and contacts no one."],
          ["Review queue", "Risky steps waiting for your approval."],
          ["Credits", "What recovery work costs. Included in plans; extra packs available."],
          ["Success fee", "A percentage of payments RetryHawk recovered. Never on payments customers made on their own."],
          ["MRR / ARR", "Monthly / annual recurring revenue from your subscriptions."],
          ["Churn", "Subscriptions that ended in a period."],
          ["Pre-dunning", "Reminding customers before a card expires, so the payment never fails."],
        ]}
      />
    ),
  },
];

export const DOC_GROUPS = [...new Set(DOCS.map((d) => d.group))];
