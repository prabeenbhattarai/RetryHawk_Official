"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, notifyChange } from "@/lib/client";
import { DECLINE_CODES, classifyDecline } from "@/lib/core/declines";
import { Button, CategoryBadge, Field, Input, Modal, Select } from "@/components/ui";
import { useToast } from "@/components/ui/toast";

export function SimulateModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState("insufficient_funds");
  const [amount, setAmount] = useState("49");
  const [currency, setCurrency] = useState("USD");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const info = classifyDecline(code);

  async function submit() {
    setBusy(true);
    try {
      const r = await api<{ payment: { id: string; customer: { name: string } }; sequence: { name: string } }>("/api/simulate", {
        json: { declineCode: code, amount: Number(amount) || 49, currency, customerName: name || undefined },
      });
      notifyChange();
      toast({ kind: "success", title: "Webhook ingested", body: `${r.payment.customer.name} enrolled in “${r.sequence.name}”` });
      onClose();
      router.push(`/dashboard/payments/${r.payment.id}`);
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Simulate a failed payment"
      subtitle="Sends a test invoice.payment_failed webhook through the full ingest → classify → schedule pipeline."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Send test webhook
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Decline code" className="col-span-2">
          <Select value={code} onChange={(e) => setCode(e.target.value)}>
            {DECLINE_CODES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <div className="col-span-2 flex items-start gap-2 rounded-lg bg-paper px-3 py-2.5 text-xs text-muted">
          <CategoryBadge category={info.category} />
          <span>{info.advice}</span>
        </div>
        <Field label="Amount">
          <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Currency">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {["USD", "AUD", "EUR", "GBP", "INR", "CAD"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Customer name" hint="optional" className="col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Random test customer" />
        </Field>
      </div>
    </Modal>
  );
}
