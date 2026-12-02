import { Suspense } from "react";
import type { Metadata } from "next";
import { V2AccountStudio } from "@/components/v2/account/V2AccountStudio";
import { listEnabledOAuthProviders } from "@/server/oauthService";

export const metadata: Metadata = { title: "Account · Colorful Memories" };

export default async function AccountPage() {
  const oauthProviders = await listEnabledOAuthProviders();
  return (
    <Suspense fallback={null}>
      <V2AccountStudio oauthProviders={oauthProviders} />
    </Suspense>
  );
}
