import { handle, type Ctx } from "@/lib/server/http";
import { audit } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveTestTemplate } from "@/server/live-config";

export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const { to, templateId } = (await req.json()) as { to: string; templateId: string };
  if (await isLive()) return handle(() => liveTestTemplate(templateId || id, to));
  return handle(() => {
    if (!to || !/.+@.+\..+|^\+?\d[\d\s]{6,}$/.test(to)) throw new Error("Enter a valid email or phone number");
    audit("Alex Rivera", "template.test_sent", "template", templateId, to);
    return { sent: true, to, messageId: "pm_" + Math.random().toString(36).slice(2, 12) };
  });
}
