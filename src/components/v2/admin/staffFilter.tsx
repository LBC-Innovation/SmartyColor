"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Switch } from "@/components/v2/admin/ui";
import * as api from "@/lib/api/client";

/**
 * "Hide staff": leave staff accounts (anyone holding a permission) out of the Overview,
 * Financials, AI usage and Files & storage pages. One choice for all four pages, remembered in
 * this browser; it starts on (staff hidden) until an admin turns it off.
 */

const KEY = "cm_admin_hide_staff";
const listeners = new Set<() => void>();

/** On unless this browser saved "0" (turned off). */
function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useHideStaff(): [boolean, (hide: boolean) => void] {
  const hide = useSyncExternalStore(subscribe, read, () => true);
  const setHide = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(KEY, next ? "1" : "0");
    } catch {
      // Storage blocked: the choice lasts until the page reloads.
    }
    listeners.forEach((l) => l());
  }, []);
  return [hide, setHide];
}

/** Staff account ids, loaded only while `enabled`. Null until loaded (or on error). */
export function useStaffIds(enabled: boolean): Set<string> | null {
  const [ids, setIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void api.adminStaffIds().then((r) => {
      if (alive && !api.isError(r)) setIds(new Set(r.data?.ids ?? []));
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return enabled ? ids : null;
}

/** The page-header control. */
export function HideStaffToggle() {
  const [hide, setHide] = useHideStaff();
  return (
    <label
      className="inline-flex h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-v2-navy"
      title="Leave out activity from staff accounts (anyone with an admin permission) on Overview, Financials, AI usage and Files & storage"
    >
      <Switch checked={hide} onChange={setHide} label="Hide staff activity" />
      Hide staff
    </label>
  );
}
