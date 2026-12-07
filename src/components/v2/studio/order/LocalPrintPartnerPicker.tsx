"use client";

import { Store } from "lucide-react";
import { useId, useRef, useState } from "react";
import { V2Modal, V2ModalActions, V2ModalBody } from "@/components/v2/ui/V2Modal";
import { WalgreensStorePicker } from "@/components/v2/studio/order/WalgreensStorePicker";
import { LOCAL_PRINT_COPY } from "@/content/marketing";
import type { WalgreensStore } from "@/lib/walgreens/types";

/** The print partners a "Print locally" book can go to. Walgreens is the only one for now. */
export const LOCAL_PRINT_PARTNERS = [{ id: "walgreens", name: "Walgreens" }] as const;
export type LocalPrintPartnerId = (typeof LOCAL_PRINT_PARTNERS)[number]["id"];

type PickerProps = {
  value: WalgreensStore | null;
  /** A store was picked. */
  onChange: (store: WalgreensStore) => void;
};

/**
 * "Print locally": choose a print partner, then find one of its stores by zip code. A book that
 * already has a store starts on that partner.
 */
export function LocalPrintPartnerPicker({ value, onChange }: PickerProps) {
  const idBase = useId();
  const [partner, setPartner] = useState<LocalPrintPartnerId | "">(value ? "walgreens" : "");

  return (
    <div className="space-y-4 text-sm">
      <div>
        <label htmlFor={`${idBase}-partner`} className="mb-1 block font-semibold text-v2-ink">
          {LOCAL_PRINT_COPY.partnerLabel}
        </label>
        <select
          id={`${idBase}-partner`}
          className="v2-input w-full"
          value={partner}
          onChange={(e) => setPartner(e.target.value as LocalPrintPartnerId | "")}
        >
          <option value="" disabled>
            {LOCAL_PRINT_COPY.partnerPlaceholder}
          </option>
          {LOCAL_PRINT_PARTNERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {partner === "walgreens" ? <WalgreensStorePicker value={value} onChange={onChange} /> : null}
    </div>
  );
}

type ModalProps = {
  value: WalgreensStore | null;
  onClose: () => void;
  /** The customer picked a store and pressed Continue. */
  onDone: (store: WalgreensStore) => void;
};

/** The partner and store choice as a dialog, for the "Print locally" cards. */
export function LocalPrintPartnerModal({ value, onClose, onDone }: ModalProps) {
  const [store, setStore] = useState<WalgreensStore | null>(value);
  const continueRef = useRef<HTMLButtonElement>(null);
  function pick(next: WalgreensStore) {
    setStore(next);
    // The store list is long on a phone: bring Continue into view once a store is picked.
    requestAnimationFrame(() => continueRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }
  return (
    <V2Modal
      icon={<Store />}
      title={LOCAL_PRINT_COPY.modalTitle}
      description={LOCAL_PRINT_COPY.modalIntro}
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <V2ModalBody>
        <LocalPrintPartnerPicker value={store} onChange={pick} />
      </V2ModalBody>
      <V2ModalActions>
        <button type="button" className="v2-btn-outline min-h-11 px-4" onClick={onClose}>
          Cancel
        </button>
        <button
          ref={continueRef}
          type="button"
          className="v2-btn-primary min-h-11 px-4"
          disabled={!store}
          onClick={() => store && onDone(store)}
        >
          {LOCAL_PRINT_COPY.continueButton}
        </button>
      </V2ModalActions>
    </V2Modal>
  );
}
