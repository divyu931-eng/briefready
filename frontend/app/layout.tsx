import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { ApiStatus } from "@/components/ApiStatus";

export const metadata: Metadata = {
  title: "BriefReady — turn messy client chats into grounded briefs",
  description:
    "Paste the WhatsApp thread. BriefReady separates what is confirmed from what is unclear and missing, then hands you the brief, the questions, the tool stack and the price guardrail.",
};

const NAV = [
  { href: "/", label: "Intake" },
  { href: "/review", label: "Review" },
  { href: "/board", label: "Triage board" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="sticky top-0 z-40 border-b border-[color:var(--line)] bg-[rgba(9,14,13,0.72)] backdrop-blur-xl">
          <div className="mx-auto flex max-w-[1280px] items-center gap-6 px-5 py-3">
            <Link href="/" className="flex items-center gap-2.5 no-underline">
              <span
                aria-hidden
                className="grid h-8 w-8 place-items-center rounded-xl border border-[rgba(159,240,205,0.28)] bg-[rgba(159,240,205,0.10)] text-[15px]"
                style={{ color: "var(--mint)" }}
              >
                ✦
              </span>
              <span className="text-[15px] font-semibold tracking-[-0.02em]">BriefReady</span>
            </Link>
            <nav className="ml-2 flex items-center gap-1">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium text-[color:var(--ink-2)] no-underline transition hover:bg-white/5 hover:text-[color:var(--ink)]"
                >
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto">
              <ApiStatus />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1280px] px-5 py-7">{children}</main>
        <footer className="mx-auto max-w-[1280px] px-5 pb-10 pt-2 text-[11px] text-[color:var(--ink-3)]">
          Nothing is invented. Unresolved scope stays <b>To be confirmed</b>, and every quote is
          re-checked against the client text before it is shown.
        </footer>
      </body>
    </html>
  );
}
