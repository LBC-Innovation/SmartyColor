import type { Metadata } from "next";
import { Suspense } from "react";
import { V2SignInStudio } from "@/components/v2/auth/V2SignInStudio";
import { listEnabledOAuthProviders } from "@/server/oauthService";

export const metadata: Metadata = {
  title: "Sign in | Colorful Memories",
  alternates: { canonical: "/sign-in" },
};

export default async function SignInPage() {
  const oauthProviders = await listEnabledOAuthProviders();
  return (
    <Suspense fallback={null}>
      <V2SignInStudio oauthProviders={oauthProviders} />
    </Suspense>
  );
}
