import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DM_Sans } from "next/font/google";
import { StandaloneVisitTracker } from "@/components/v2/VisitTracker";

// The address is the secret: never send it along as a referrer.
export const metadata: Metadata = { referrer: "no-referrer" };

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });

/** A book's photos page sits outside the studio shell: no app chrome, the page scrolls normally. */
export default function BookPhotosLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${dmSans.variable} min-h-dvh bg-v2-bg text-v2-ink`}
      style={{ fontFamily: "var(--font-dm-sans), ui-sans-serif, system-ui, sans-serif" }}
    >
      <StandaloneVisitTracker />
      {children}
    </div>
  );
}
