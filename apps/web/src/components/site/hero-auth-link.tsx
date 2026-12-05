"use client";

import Link from "next/link";
import { useSession } from "@/lib/use-session";

/** Hero button: "Open dashboard" when already signed in, otherwise "Sign in to your dashboard". */
export function HeroAuthLink() {
  const session = useSession();
  const inSession = !!session?.signedIn;
  return (
    <Link href={inSession ? "/dashboard" : "/login"} className="inline-flex h-12 items-center rounded-full border-2 border-ink px-7 text-[16px] font-semibold text-ink transition hover:bg-ink hover:text-paper">
      {inSession ? "Open dashboard" : "Sign in to your dashboard"}
    </Link>
  );
}
