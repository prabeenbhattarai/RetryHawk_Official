"use client";

import { Building2, MessageSquareText } from "lucide-react";
import Link from "next/link";

/** Shown when someone tries to use a personal mailbox (gmail, outlook…). */
export function PersonalEmailNotice({ message, email }: { message: string; email?: string }) {
  return (
    <div className="animate-fade-up rounded-xl border border-amber/30 bg-amber-soft p-4 text-xs text-[#8a5a0c]">
      <div className="flex items-start gap-2.5">
        <Building2 className="mt-0.5 size-4 shrink-0" />
        <div>
          <div className="font-semibold text-ink">Business email required</div>
          <p className="mt-1 leading-relaxed">{message}</p>
          <Link
            href={`/contact${email ? `?email=${encodeURIComponent(email)}` : ""}`}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-night px-3 py-1.5 font-medium text-white hover:bg-night-2"
          >
            <MessageSquareText className="size-3.5" /> Contact us for a personal business
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return <p className="rounded-lg bg-ember-soft px-3 py-2 text-xs text-[#9b2c1b]">{message}</p>;
}
