import { describe, expect, it } from "vitest";
import { computeStripeMetrics, convertMinor, toInvoiceLite, toSubLite, type InvoiceLite, type SubLite } from "./stripe-metrics";

const NOW = Date.UTC(2026, 11, 5, 12); // 5 Dec 2026
const now = NOW / 1000;
const DAY = 86_400;
const ago = (d: number) => Math.round(now - d * DAY);

const sub = (o: Partial<SubLite>): SubLite => ({
  id: "sub", customer: "cus", status: "active", created: ago(200), endedAt: null, trialEnd: null, periodEnd: ago(-10),
  cancelAtPeriodEnd: false, currency: "USD", periodAmount: 2900, monthlyAmount: 2900, ...o,
});
const inv = (o: Partial<InvoiceLite>): InvoiceLite => ({
  id: "in", customer: "cus", created: ago(5), status: "paid", amountDue: 2900, amountPaid: 2900, currency: "USD", attemptCount: 1, paidAt: ago(5), ...o,
});

describe("MRR and subscriptions", () => {
  it("counts active and past-due subscriptions, not trials or cancelled ones", () => {
    const m = computeStripeMetrics(
      [
        sub({ id: "a", customer: "c1" }),
        sub({ id: "b", customer: "c2", status: "past_due", monthlyAmount: 1000, periodAmount: 1000 }),
        sub({ id: "t", customer: "c3", status: "trialing", trialEnd: ago(-7) }),
        sub({ id: "x", customer: "c4", status: "canceled", endedAt: ago(10) }),
        sub({ id: "i", customer: "c5", status: "incomplete" }),
      ],
      [],
      NOW,
    );
    expect(m.mrr).toBe(3900);
    expect(m.arr).toBe(3900 * 12);
    expect(m.activeSubscriptions).toBe(2);
    expect(m.trialing).toBe(1);
    expect(m.pastDue).toBe(1);
    expect(m.payingCustomers).toBe(2);
    expect(m.arpu).toBe(1950);
  });

  it("rebuilds MRR 30 days ago and churn from start and end dates", () => {
    const m = computeStripeMetrics(
      [
        sub({ id: "old" }),
        sub({ id: "new", created: ago(3) }),
        sub({ id: "gone", status: "canceled", endedAt: ago(10) }),
      ],
      [],
      NOW,
    );
    expect(m.mrrPrev30).toBe(2900 * 2); // "old" and "gone" were billing then
    expect(m.mrr).toBe(2900 * 2); // "old" and "new" now
    expect(m.newSubscriptions30).toBe(1);
    expect(m.churned30).toBe(1);
    expect(m.churnRate30).toBeCloseTo(0.5);
  });

  it("normalises yearly and weekly prices to a month", () => {
    const base = { id: "s", customer: "c", status: "active", created: ago(10), start_date: ago(10), ended_at: null, trial_end: null, cancel_at_period_end: false, currency: "usd" };
    const yearly = toSubLite({ ...base, items: { data: [{ quantity: 2, current_period_end: ago(-300), price: { unit_amount: 12000, recurring: { interval: "year", interval_count: 1 } } }] } } as never);
    expect(yearly.monthlyAmount).toBe(2000);
    expect(yearly.periodAmount).toBe(24000);
    const weekly = toSubLite({ ...base, items: { data: [{ quantity: 1, price: { unit_amount: 1200, recurring: { interval: "week", interval_count: 1 } } }] } } as never);
    expect(weekly.monthlyAmount).toBe(5200);
  });

  it("lists renewals in the next 7 days and subscriptions set to cancel", () => {
    const m = computeStripeMetrics([sub({ id: "soon", periodEnd: ago(-3) }), sub({ id: "later", periodEnd: ago(-20) }), sub({ id: "leaving", periodEnd: ago(-2), cancelAtPeriodEnd: true })], [], NOW);
    expect(m.renewals7d).toEqual({ count: 1, amount: 2900 });
    expect(m.cancelling).toEqual({ count: 1, mrr: 2900 });
  });
});

describe("revenue and payment health", () => {
  it("sums paid revenue for this and the previous 30 days", () => {
    const m = computeStripeMetrics([], [inv({ id: "1", paidAt: ago(2) }), inv({ id: "2", paidAt: ago(40), created: ago(40) }), inv({ id: "3", status: "open", amountPaid: 0, paidAt: null })], NOW);
    expect(m.revenue30).toBe(2900);
    expect(m.revenuePrev30).toBe(2900);
  });

  it("splits first-try payments, failures, recoveries and what is still owed", () => {
    const m = computeStripeMetrics(
      [],
      [
        inv({ id: "ok" }),
        inv({ id: "ok2" }),
        inv({ id: "saved", attemptCount: 3 }),
        inv({ id: "owed", status: "open", amountPaid: 0, paidAt: null, attemptCount: 2, amountDue: 5000 }),
        inv({ id: "free", amountDue: 0, amountPaid: 0 }),
        inv({ id: "draft", status: "draft", attemptCount: 0 }),
      ],
      NOW,
    );
    expect(m.payments90.attempted).toBe(4);
    expect(m.payments90.paidFirstTry).toBe(2);
    expect(m.payments90.failed).toBe(2);
    expect(m.payments90.recoveredAfterFailure).toBe(1);
    expect(m.payments90.recoveredAmount).toBe(2900);
    expect(m.payments90.outstandingAmount).toBe(5000);
    expect(m.payments90.successRate).toBe(0.5);
  });

  it("builds 12 months of history, oldest first", () => {
    const m = computeStripeMetrics([sub({ created: ago(100) })], [inv({ id: "a", paidAt: ago(1), created: ago(1) }), inv({ id: "b", status: "open", amountPaid: 0, paidAt: null, attemptCount: 2, created: ago(1) })], NOW);
    expect(m.monthly).toHaveLength(12);
    expect(m.monthly[11]).toMatchObject({ month: "2026-12", revenue: 2900, failed: 2900, mrr: 2900 });
    expect(m.monthly[0].month).toBe("2026-01");
    expect(m.monthly[0].mrr).toBe(0); // subscription started in August
    expect(m.trackingSince?.slice(0, 10)).toBe("2026-08-27");
  });

  it("an empty account gives zeros, not errors", () => {
    const m = computeStripeMetrics([], [], NOW);
    expect(m.mrr).toBe(0);
    expect(m.payments90.successRate).toBe(1);
    expect(m.trackingSince).toBeNull();
    expect(m.currency).toBe("USD");
  });
});

describe("currencies", () => {
  it("shows the main currency and converts the rest", () => {
    const m = computeStripeMetrics([sub({ id: "au", currency: "AUD", monthlyAmount: 10000 }), sub({ id: "us", currency: "USD", monthlyAmount: 100 })], [], NOW);
    expect(m.currency).toBe("AUD");
    expect(m.mixedCurrencies).toBe(true);
    expect(m.mrr).toBe(10000 + convertMinor(100, "USD", "AUD"));
  });

  it("handles zero-decimal currencies", () => {
    expect(convertMinor(500, "USD", "USD")).toBe(500);
    const yen = convertMinor(10000, "USD", "JPY"); // $100 in yen, no minor units
    expect(yen).toBeGreaterThan(5000);
    expect(yen).toBeLessThan(30000);
  });
});

describe("Stripe's definitions", () => {
  it("subtracts percent and fixed-amount coupons from MRR while they last", () => {
    const m = computeStripeMetrics(
      [
        sub({ id: "pct", monthlyAmount: 10000, discounts: [{ percentOff: 20, amountOff: null, start: ago(60), end: null }] }), // $100 - 20%
        sub({ id: "amt", monthlyAmount: 10000, monthsPerPeriod: 1, discounts: [{ percentOff: null, amountOff: 2500, start: ago(60), end: null }] }), // $100 - $25
        sub({ id: "ended", monthlyAmount: 10000, discounts: [{ percentOff: 50, amountOff: null, start: ago(120), end: ago(20) }] }), // coupon ended 20 days ago
        sub({ id: "yearly", monthlyAmount: 10000, monthsPerPeriod: 12, discounts: [{ percentOff: null, amountOff: 12000, start: ago(10), end: null }] }), // $120/yr off = $10/mo
      ],
      [],
      NOW,
    );
    expect(m.mrr).toBe(8000 + 7500 + 10000 + 9000);
    // 30 days ago the 50% coupon was still running and the yearly coupon hadn't started.
    expect(m.mrrPrev30).toBe(8000 + 7500 + 5000 + 10000);
  });

  it("reads coupons from Stripe objects (old and new API shapes, item-level)", () => {
    const base = { id: "s", customer: "c", status: "active", created: ago(10), start_date: ago(10), ended_at: null, trial_end: null, cancel_at_period_end: false, currency: "usd" };
    const s = toSubLite({
      ...base,
      discounts: [{ start: ago(5), end: null, coupon: { percent_off: 10 } }, { start: ago(5), end: null, source: { coupon: { amount_off: 500 } } }, "di_unexpanded"],
      items: { data: [{ quantity: 1, price: { unit_amount: 5000, recurring: { interval: "month", interval_count: 1 } }, discounts: [{ start: ago(5), end: null, coupon: { percent_off: 50 } }] }] },
    } as never);
    expect(s.discounts?.map(({ percentOff, amountOff, monthlyOff, fromInvoice }) => ({ percentOff, amountOff, monthlyOff, fromInvoice }))).toEqual([
      { percentOff: 10, amountOff: null, monthlyOff: undefined, fromInvoice: undefined },
      { percentOff: null, amountOff: 500, monthlyOff: undefined, fromInvoice: undefined },
      { percentOff: null, amountOff: null, monthlyOff: undefined, fromInvoice: true }, // an id only: read from the invoice
      { percentOff: null, amountOff: null, monthlyOff: 2500, fromInvoice: undefined }, // 50% of that item's $50
    ]);
  });

  it("takes usage-based subscriptions from their latest invoice, without tax", () => {
    const m = computeStripeMetrics(
      [sub({ id: "metered", usageBased: true, monthlyAmount: 0 })],
      [
        inv({ id: "old", subscription: "metered", created: ago(40), amountDue: 3000, totalExcludingTax: 3000, periodStart: ago(70), periodEnd: ago(40) }),
        inv({ id: "new", subscription: "metered", created: ago(10), amountDue: 5500, tax: 500, totalExcludingTax: 5000, periodStart: ago(40), periodEnd: ago(10) }),
      ],
      NOW,
    );
    expect(m.mrr).toBeGreaterThan(4900);
    expect(m.mrr).toBeLessThan(5200);
    expect(m.mrrPrev30).toBeGreaterThan(2900); // the older invoice
    expect(m.mrrPrev30).toBeLessThan(3200);
  });

  it("counts revenue without tax and minus refunds", () => {
    const m = computeStripeMetrics(
      [],
      [inv({ id: "a", amountPaid: 11000, amountDue: 11000, tax: 1000, paidAt: ago(3) }), inv({ id: "b", amountPaid: 5000, amountDue: 5000, paidAt: ago(4) })],
      NOW,
      { refunds: [{ amount: 2000, currency: "USD", created: ago(2) }] },
    );
    expect(m.revenue30).toBe(10000 + 5000 - 2000);
    expect(m.monthly[11].revenue).toBe(13000);
  });

  it("splits months in the account's time zone and shows its default currency", () => {
    // 30 Nov 2026 20:00 UTC is already 1 Dec 07:00 in Sydney.
    const lateNov = Date.UTC(2026, 10, 30, 20) / 1000;
    const invoices = [inv({ id: "edge", paidAt: lateNov, created: lateNov, amountPaid: 4000, amountDue: 4000 })];
    expect(computeStripeMetrics([], invoices, NOW).monthly.find((x) => x.month === "2026-11")?.revenue).toBe(4000);
    const syd = computeStripeMetrics([], invoices, NOW, { timeZone: "Australia/Sydney", currency: "aud" });
    expect(syd.monthly.find((x) => x.month === "2026-12")?.revenue).toBe(convertMinor(4000, "USD", "AUD"));
    expect(syd.currency).toBe("AUD");
  });

  it("reads tax, subscription and period from a Stripe invoice", () => {
    const i = toInvoiceLite({
      id: "in_1", customer: "cus_1", created: ago(1), status: "paid", amount_due: 1100, amount_paid: 1100, currency: "usd", attempt_count: 1,
      status_transitions: { paid_at: ago(1) }, total: 1100, total_excluding_tax: 1000, period_start: ago(31), period_end: ago(1),
      parent: { subscription_details: { subscription: "sub_1" } },
    } as never);
    expect(i).toMatchObject({ subscription: "sub_1", tax: 100, totalExcludingTax: 1000, periodStart: ago(31), periodEnd: ago(1) });
  });

  it("takes GST out of tax-inclusive prices, like Stripe ($20 incl. 10% GST = $18.18)", () => {
    const m = computeStripeMetrics(
      [sub({ id: "gst", currency: "AUD", monthlyAmount: 2000, taxInclusive: true, customerName: "Acme" })],
      [inv({ id: "i1", subscription: "gst", currency: "AUD", amountDue: 2000, amountPaid: 2000, total: 2000, tax: 182, totalExcludingTax: 1818, created: ago(5), paidAt: ago(5) })],
      NOW,
      { currency: "AUD" },
    );
    expect(m.mrr).toBe(1818);
    expect(m.mrrBreakdown?.[0]).toMatchObject({ customer: "Acme", list: 2000, discount: 0, tax: 182, mrr: 1818 });
    expect(m.mrrBreakdown?.[0].notes.join(" ")).toMatch(/includes tax: 10% removed/);
  });

  it("applies a coupon on the customer when the subscription has none of its own", () => {
    const base = { id: "s", status: "active", created: ago(10), start_date: ago(10), ended_at: null, trial_end: null, cancel_at_period_end: false, currency: "usd", discounts: [] };
    const items = { data: [{ quantity: 1, price: { unit_amount: 2000, tax_behavior: "exclusive", recurring: { interval: "month", interval_count: 1 } } }] };
    const s1 = toSubLite({ ...base, items, customer: { id: "cus_1", name: "Sam", discount: { start: ago(20), end: null, coupon: { percent_off: 10 } } } } as never);
    expect(s1.discounts).toMatchObject([{ percentOff: 10, amountOff: null, start: ago(20), end: null }]);
    expect(s1.customerName).toBe("Sam");
    expect(computeStripeMetrics([{ ...s1 }], [], NOW).mrr).toBe(1800);
    // The subscription's own coupon wins over the customer's.
    const s2 = toSubLite({ ...base, items, discounts: [{ start: ago(5), end: null, coupon: { amount_off: 500 } }], customer: { id: "cus_1", discount: { start: ago(20), end: null, coupon: { percent_off: 10 } } } } as never);
    expect(s2.discounts).toMatchObject([{ percentOff: null, amountOff: 500, start: ago(5), end: null }]);
  });

  it("lists trials in the breakdown without counting them", () => {
    const m = computeStripeMetrics([sub({ id: "t", status: "trialing", trialEnd: ago(-5), monthlyAmount: 3000 }), sub({ id: "a", monthlyAmount: 1000 })], [], NOW);
    expect(m.mrr).toBe(1000);
    expect(m.mrrBreakdown?.map((l) => [l.id, l.mrr])).toEqual([["a", 1000], ["t", 0]]);
    expect(m.mrrBreakdown?.[1].notes[0]).toMatch(/Trial/);
  });
  it("a 100% coupon Stripe won't share (deleted coupon) is read from the latest invoice", () => {
    const base = { status: "active", created: ago(40), start_date: ago(40), ended_at: null, trial_end: null, cancel_at_period_end: false, currency: "aud", customer: "cus" };
    const items = { data: [{ quantity: 1, price: { unit_amount: 1824, tax_behavior: "exclusive", recurring: { interval: "month", interval_count: 1 } } }] };
    const paying = toSubLite({ ...base, id: "paying", items } as never);
    // The discount points at a coupon id that isn't in the account's coupon list.
    const free = toSubLite({ ...base, id: "free", items, discounts: [{ start: ago(40), end: null, source: { coupon: "gone_100" } }] } as never, () => undefined);
    expect(free.unresolvedDiscount).toBe(true);
    const freeInvoice = toInvoiceLite({
      id: "in_free", customer: "cus", created: ago(8), status: "paid", amount_due: 0, amount_paid: 0, total: 0, total_excluding_tax: 0, subtotal: 1824, subtotal_excluding_tax: 1824,
      total_discount_amounts: [{ amount: 1824, discount: "di_1" }], currency: "aud", attempt_count: 0, parent: { subscription_details: { subscription: "free" } },
    } as never);
    const m = computeStripeMetrics([paying, free], [freeInvoice, inv({ id: "in_p", subscription: "paying", currency: "AUD", amountDue: 1824, amountPaid: 1824 })], NOW, { currency: "AUD" });
    expect(m.mrr).toBe(1824);
    const line = m.mrrBreakdown?.find((l) => l.id === "free");
    expect(line).toMatchObject({ list: 1824, discount: 1824, mrr: 0 });
    expect(line?.notes.join(" ")).toMatch(/100% off, read from the latest invoice/);
  });

  it("an unexpanded discount id still counts as a coupon to look for", () => {
    const s = toSubLite({ id: "s", status: "active", created: ago(5), start_date: ago(5), ended_at: null, trial_end: null, cancel_at_period_end: false, currency: "usd", customer: "c", discounts: ["di_123"], items: { data: [] } } as never);
    expect(s.unresolvedDiscount).toBe(true);
  });
  it("a discount Stripe put on the current invoice (one-time or invoice coupon) counts; an old one doesn't", () => {
    const s = sub({ id: "s1", currency: "AUD", monthlyAmount: 1824, periodAmount: 1824 });
    const discounted = (created: number) => inv({ id: "i", subscription: "s1", currency: "AUD", created, amountDue: 0, amountPaid: 0, subtotalExcludingTax: 1824, discountTotal: 1824 });
    expect(computeStripeMetrics([s], [discounted(ago(10))], NOW).mrr).toBe(0);
    expect(computeStripeMetrics([s], [discounted(ago(80))], NOW).mrr).toBe(1824);
  });
});

describe("every subscription and coupon scenario, against Stripe's MRR rules", () => {
  // A Stripe subscription as the API returns it: A$18.24 a month unless told otherwise.
  const raw = (o: Record<string, unknown> = {}, item: Record<string, unknown> = {}) =>
    ({
      id: "s", customer: "cus", status: "active", created: ago(60), start_date: ago(60), ended_at: null, trial_end: null, cancel_at_period_end: false, currency: "aud", pause_collection: null, discounts: [],
      items: { data: [{ quantity: 1, current_period_end: ago(-20), price: { product: "prod_a", unit_amount: 1824, tax_behavior: "exclusive", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } }, discounts: [], ...item }] },
      ...o,
    }) as never;
  const coupon = (c: Record<string, unknown>, when: { start?: number; end?: number | null } = {}) => ({ start: when.start ?? ago(30), end: when.end ?? null, source: { coupon: { id: "co", duration: "forever", ...c } } });
  const mrr = (subs: SubLite[], invoices: InvoiceLite[] = [], discounts?: { recurring: boolean; oneTime: boolean }) => computeStripeMetrics(subs, invoices, NOW, { currency: "AUD", discounts });
  const paidCycle = (o: Partial<InvoiceLite>) => inv({ subscription: "s", currency: "AUD", billingReason: "subscription_cycle", subtotal: 1824, discountTotal: 0, amountDue: 1824, amountPaid: 1824, created: ago(10), ...o });

  it("forever 100% coupon: MRR 0, whatever the settings", () => {
    const s = toSubLite(raw({ discounts: [coupon({ percent_off: 100 })] }));
    expect(mrr([s]).mrr).toBe(0);
    expect(mrr([s], [], { recurring: false, oneTime: false }).mrr).toBe(0);
  });

  it("repeating coupon: subtracted while it lasts, follows the 'recurring discounts' switch, gone after it ends", () => {
    const on = toSubLite(raw({ discounts: [{ ...coupon({ percent_off: 50, duration: "repeating" }), end: ago(-30) }] }));
    expect(mrr([on]).mrr).toBe(912);
    expect(mrr([on], [], { recurring: false, oneTime: true }).mrr).toBe(1824);
    const ended = toSubLite(raw({ discounts: [{ ...coupon({ percent_off: 50, duration: "repeating" }), end: ago(1) }] }));
    expect(mrr([ended]).mrr).toBe(1824);
  });

  it("one-time coupon: follows the 'one-time discounts' switch, before and after it's used", () => {
    const pending = toSubLite(raw({ discounts: [coupon({ percent_off: 100, duration: "once" })] }));
    expect(mrr([pending]).mrr).toBe(0);
    expect(mrr([pending], [], { recurring: true, oneTime: false }).mrr).toBe(1824);
    // Used up: gone from the subscription, only this period's invoice shows it.
    const used = toSubLite(raw());
    const invoice = paidCycle({ discountTotal: 1824, amountDue: 0, amountPaid: 0 });
    expect(mrr([used], [invoice]).mrr).toBe(0);
    expect(mrr([used], [invoice], { recurring: true, oneTime: false }).mrr).toBe(1824);
    // Last period's discount doesn't carry into this one.
    expect(mrr([used], [{ ...invoice, created: ago(50) }]).mrr).toBe(1824);
  });

  it("deleted coupon (id only, not in the coupon list): read from the latest invoice", () => {
    const s = toSubLite(raw({ discounts: [{ start: ago(30), end: null, source: { coupon: "deleted_co" } }] }), () => undefined);
    expect(mrr([s], [paidCycle({ created: ago(40), discountTotal: 1824 })]).mrr).toBe(0);
  });

  it("customer coupon applies when the subscription has none", () => {
    const s = toSubLite(raw({ customer: { id: "cus", name: "Ana", discount: coupon({ percent_off: 100 }) } }));
    expect(mrr([s]).mrr).toBe(0);
  });

  it("coupon limited to other products takes nothing off; to this product, takes its share", () => {
    const two = { data: [
      { quantity: 1, price: { product: "prod_a", unit_amount: 1000, recurring: { interval: "month", interval_count: 1 } }, discounts: [] },
      { quantity: 1, price: { product: "prod_b", unit_amount: 824, recurring: { interval: "month", interval_count: 1 } }, discounts: [] },
    ] };
    const other = toSubLite(raw({ items: two, discounts: [coupon({ percent_off: 100, applies_to: { products: ["prod_x"] } })] }));
    expect(mrr([other]).mrr).toBe(1824);
    const onlyB = toSubLite(raw({ items: two, discounts: [coupon({ percent_off: 100, applies_to: { products: ["prod_b"] } })] }));
    expect(mrr([onlyB]).mrr).toBe(1000);
  });

  it("amount-off coupons: per invoice, spread over a yearly plan, in the subscription's currency", () => {
    const yearly = toSubLite(raw({ discounts: [coupon({ amount_off: 1200, currency: "aud" })] }, { price: { product: "p", unit_amount: 12000, recurring: { interval: "year", interval_count: 1 } } }));
    expect(mrr([yearly]).mrr).toBe(900); // (120 - 12) / 12
    const usdCoupon = toSubLite(raw({ discounts: [coupon({ amount_off: 500, currency: "usd", currency_options: { aud: { amount_off: 800 } } })] }));
    expect(mrr([usdCoupon]).mrr).toBe(1024);
    const noAud = toSubLite(raw({ discounts: [coupon({ amount_off: 500, currency: "usd" })] }));
    expect(mrr([noAud]).mrr).toBe(1824);
  });

  it("stacked coupons: amounts off first, then percentages", () => {
    const s = toSubLite(raw({ discounts: [coupon({ percent_off: 50 }), coupon({ amount_off: 224, currency: "aud" })] }));
    expect(mrr([s]).mrr).toBe(800);
  });

  it("metered items are left out; fixed items still count", () => {
    const s = toSubLite(raw({ items: { data: [
      { quantity: 1, price: { product: "a", unit_amount: 1824, recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } }, discounts: [] },
      { price: { product: "m", unit_amount: 5, recurring: { interval: "month", interval_count: 1, usage_type: "metered" } }, discounts: [] },
    ] } }));
    expect(s.meteredExcluded).toBe(true);
    expect(mrr([s]).mrr).toBe(1824);
  });

  it("unpaid, paused and trialing subscriptions are out; past due and cancelling at period end are in", () => {
    const subs = [
      toSubLite(raw({ id: "unpaid", status: "unpaid" })),
      toSubLite(raw({ id: "paused", pause_collection: { behavior: "void" } })),
      toSubLite(raw({ id: "trial", status: "trialing", trial_end: ago(-5) })),
      toSubLite(raw({ id: "pastdue", status: "past_due" })),
      toSubLite(raw({ id: "leaving", cancel_at_period_end: true })),
    ];
    const m = mrr(subs);
    expect(m.mrr).toBe(1824 * 2);
    // The chart's latest day and the headline agree.
    expect(m.dailyMrr?.at(-1)?.mrr).toBe(m.mrr);
    expect(m.mrrBreakdown?.find((l) => l.id === "unpaid")).toMatchObject({ mrr: 0 });
    expect(m.mrrBreakdown?.find((l) => l.id === "paused")).toMatchObject({ mrr: 0, status: "paused" });
  });

  it("checks each subscription against this period's invoice", () => {
    const s = toSubLite(raw({ discounts: [coupon({ percent_off: 100 })] }));
    const ok = mrr([s], [paidCycle({ discountTotal: 1824 })]);
    expect(ok.mrrCheck).toEqual({ checked: 1, differ: 0 });
    // Invoiced full price although RetryHawk sees a 100% coupon: flagged.
    const off = mrr([s], [paidCycle({})]);
    expect(off.mrrCheck).toEqual({ checked: 1, differ: 1 });
    expect(off.mrrBreakdown?.[0].check).toMatchObject({ ok: false, invoiced: 1824, expected: 0 });
  });

  it("the user's account: A$18.24 + a 100% coupon member = A$18.24", () => {
    const paying = toSubLite(raw({ id: "paying" }));
    const free = toSubLite(raw({ id: "s", customer: { id: "c2", name: "Member", discount: null }, discounts: [coupon({ percent_off: 100 })] }));
    expect(mrr([paying, free]).mrr).toBe(1824);
  });
});
