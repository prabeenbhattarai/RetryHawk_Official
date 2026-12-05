import type { Metadata } from "next";
import Script from "next/script";
import { Bricolage_Grotesque, Onest, Spline_Sans_Mono } from "next/font/google";
import { ToastProvider } from "@/components/ui/toast";
import { NavProgress } from "@/components/nav-progress";
import { THEME_SCRIPT } from "@/components/theme";
import "./globals.css";

// Display: Bricolage Grotesque (variable width + optical size) · UI: Onest · Code: Spline Sans Mono
const display = Bricolage_Grotesque({ variable: "--font-display-face", subsets: ["latin"], axes: ["opsz", "wdth"] });
const sans = Onest({ variable: "--font-ui", subsets: ["latin"] });
const mono = Spline_Sans_Mono({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "RetryHawk | Recover failed subscription payments", template: "%s · RetryHawk" },
  description:
    "Smart retries, multi-channel reminders and pre-dunning that win back the revenue your billing provider lets slip.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <Script id="theme" strategy="beforeInteractive">
          {THEME_SCRIPT}
        </Script>
      </head>
      <body className="min-h-full" suppressHydrationWarning>
        <NavProgress />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
