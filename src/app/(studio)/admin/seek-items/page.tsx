import { V2AdminPermissionGate } from "@/components/v2/auth/V2AdminPermissionGate";
import { SeekItemsStudio } from "@/components/v2/admin/seek-items/SeekItemsStudio";
import { SEEK_ITEMS_PERMISSION } from "@/components/v2/admin/seek-items/types";

export const dynamic = "force-dynamic";

export default function AdminSeekItemsPage() {
  return (
    <V2AdminPermissionGate permission={SEEK_ITEMS_PERMISSION}>
      <SeekItemsStudio />
    </V2AdminPermissionGate>
  );
}
