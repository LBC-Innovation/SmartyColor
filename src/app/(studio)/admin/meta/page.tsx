import { V2AdminPermissionGate } from "@/components/v2/auth/V2AdminPermissionGate";
import { MetaStudio } from "@/components/v2/admin/meta/MetaStudio";

export const dynamic = "force-dynamic";

export default function AdminMetaPage() {
  return (
    <V2AdminPermissionGate permission="finance:view">
      <MetaStudio />
    </V2AdminPermissionGate>
  );
}
