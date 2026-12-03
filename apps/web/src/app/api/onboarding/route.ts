import { delay, handle } from "@/lib/server/http";
import { audit, db, getSettings, toggleIntegration, updateSettings } from "@/lib/mock/store";

type Body =
  | { step: "connect"; provider: string }
  | { step: "import" }
  | { step: "sequence"; sequenceId: string; mode: "own" | "messaging_only" }
  | { step: "domain"; domain: string }
  | { step: "verify" }
  | { step: "live" };

export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  if (body.step === "connect" || body.step === "verify") await delay(700);
  return handle(() => {
    const d = db();
    switch (body.step) {
      case "connect": {
        const i = d.integrations.find((x) => x.id === body.provider);
        if (i && i.status !== "connected") toggleIntegration(body.provider, true);
        return { connected: true, account: i?.account ?? "acct_test", providerRetriesEnabled: body.provider === "stripe" };
      }
      case "import": {
        const since = Date.now() - 90 * 86_400_000;
        const ps = d.payments.filter((p) => new Date(p.failedAt).getTime() >= since);
        return { invoices: ps.length, amount: ps.reduce((a, p) => a + p.amount, 0), active: ps.filter((p) => p.status === "active").length, customers: new Set(ps.map((p) => p.customer.id)).size };
      }
      case "sequence": {
        d.sequences.forEach((s) => (s.isDefault = s.id === body.sequenceId));
        updateSettings({ retry: { ...getSettings().retry, mode: body.mode } });
        return { ok: true };
      }
      case "domain":
        updateSettings({ sendingDomain: { ...getSettings().sendingDomain, domain: body.domain, status: "pending" } });
        return getSettings().sendingDomain;
      case "verify":
        updateSettings({ sendingDomain: { ...getSettings().sendingDomain, status: "verified", records: getSettings().sendingDomain.records.map((r) => ({ ...r, status: "verified" as const })) } });
        return getSettings().sendingDomain;
      case "live":
        updateSettings({ onboarded: true });
        audit("Alex Rivera", "workspace.live", "merchant", "northwind");
        return { ok: true };
    }
  });
}
