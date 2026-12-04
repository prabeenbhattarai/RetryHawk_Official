import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@retryhawk/db";
import { AppShell } from "@/components/app/shell";
import { SetupGate } from "@/components/app/setup-gate";
import { currentSession } from "@/server/session";

// Signed-in users only. Until a billing provider is connected, every dashboard page
// shows the setup screen instead: there is nothing to recover without one.
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const s = await currentSession();
  if (!s) redirect("/login?next=/dashboard");

  const connections = await prisma().connection.count({ where: { merchantId: s.merchant.id, status: "active" } });
  const devSkip = process.env.NODE_ENV !== "production" && (await cookies()).get("rh-setup-skip")?.value === "1";
  const needsSetup = connections === 0 && !devSkip;

  return (
    <AppShell account={{ name: s.user.name, email: s.user.email, role: s.user.role, merchant: s.merchant.name, plan: s.merchant.plan }} setup={needsSetup}>
      {needsSetup ? <SetupGate canConnect={["owner", "admin"].includes(s.user.role)} userName={s.user.name} merchant={s.merchant.name} /> : children}
    </AppShell>
  );
}
