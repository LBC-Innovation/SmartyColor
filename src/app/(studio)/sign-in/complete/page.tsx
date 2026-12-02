import type { Metadata } from "next";
import { V2OAuthComplete } from "@/components/v2/auth/V2OAuthComplete";

export const metadata: Metadata = {
  title: "Signing in | Colorful Memories",
  robots: { index: false, follow: false },
};

export default function OAuthCompletePage() {
  return <V2OAuthComplete />;
}
