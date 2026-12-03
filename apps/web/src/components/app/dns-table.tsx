"use client";

import { Check, Copy, Globe2, Loader2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui";
import type { Settings } from "@/lib/types";

export function DnsTable({ records }: { records: Settings["sendingDomain"]["records"] }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <table className="w-full text-xs">
        <thead className="bg-paper text-left text-[10px] tracking-wider text-faint uppercase">
          <tr>
            <th className="px-3 py-2 font-medium">Type</th>
            <th className="px-3 py-2 font-medium">Host</th>
            <th className="px-3 py-2 font-medium">Value</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.host + r.type} className="border-t border-line">
              <td className="px-3 py-2 font-mono font-semibold">{r.type}</td>
              <td className="max-w-[180px] truncate px-3 py-2 font-mono text-[11px]">{r.host}</td>
              <td className="px-3 py-2">
                <div className="flex max-w-[280px] items-center gap-1.5">
                  <span className="truncate font-mono text-[11px] text-muted">{r.value}</span>
                  <button
                    className="cursor-pointer text-faint hover:text-ink"
                    onClick={() => {
                      navigator.clipboard.writeText(r.value);
                      setCopied(r.host);
                      setTimeout(() => setCopied(null), 1200);
                    }}
                  >
                    {copied === r.host ? <Check className="size-3 text-forest" /> : <Copy className="size-3" />}
                  </button>
                </div>
              </td>
              <td className="px-3 py-2">
                {r.status === "verified" ? (
                  <Badge tone="green" dot>
                    Verified
                  </Badge>
                ) : (
                  <Badge tone="amber">
                    <Loader2 className="size-3 animate-spin" /> Pending
                  </Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-1.5 border-t border-line bg-paper px-3 py-2 text-[11px] text-muted">
        <Globe2 className="size-3" /> SPF, DKIM and DMARC aligned, as Gmail &amp; Yahoo require for bulk senders.
      </div>
    </div>
  );
}
