"use client";

import { useEffect, useRef } from "react";
import { Check, Layers, Loader2 } from "lucide-react";
import { V2Modal, V2ModalActions, V2ModalBody } from "@/components/v2/ui/V2Modal";
import { cn } from "@/lib/cn";
import type { BookWizardPhotoPage } from "@/lib/print/bookWizardTypes";

export type SheetVersionChoice = {
  page: BookWizardPhotoPage;
  /** The page's number in the printed book. */
  pageNumber: number;
};

type Props = {
  choices: SheetVersionChoice[];
  /** The page being switched and the version it is switching to, while that saves. */
  saving: { pageId: string; revisionId: string } | null;
  /** Page and version just switched to, so it can draw the eye. */
  justPicked: { pageId: string; revisionId: string } | null;
  onPick: (pageId: string, revisionId: string) => void;
  onClose: () => void;
};

/** Pages with more than one rendered sheet, each version large enough to compare, the printed one marked. */
export function BookSheetVersionsModal({ choices, saving, justPicked, onPick, onClose }: Props) {
  const pickedRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    pickedRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [justPicked]);

  return (
    <V2Modal
      onClose={onClose}
      maxWidthClass="max-w-4xl"
      icon={<Layers />}
      eyebrow="Your book"
      title="Choose which version prints"
      description={
        choices.length === 1
          ? "This page has more than one version. Tap the one you want in your book."
          : `These ${choices.length} pages have more than one version. Tap the one you want in your book.`
      }
    >
      <V2ModalBody className="space-y-6">
        {choices.map(({ page, pageNumber }) => {
          const versions = page.sheetVersions ?? [];
          const savingHere = saving?.pageId === page.id;
          return (
            <section key={page.id} aria-label={`Page ${pageNumber}`}>
              <h3 className="text-sm font-semibold text-v2-ink">
                Page {pageNumber}
                <span className="font-normal text-v2-muted"> · {versions.length} versions</span>
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {versions.map((version, i) => {
                  const selected = version.revisionId === page.revisionId;
                  const savingThis = savingHere && saving?.revisionId === version.revisionId;
                  const fresh =
                    selected && justPicked?.pageId === page.id && justPicked.revisionId === version.revisionId;
                  return (
                    <button
                      key={version.revisionId}
                      ref={fresh ? pickedRef : undefined}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`Version ${i + 1}${selected ? ", printing in your book" : ""}`}
                      disabled={selected || savingHere}
                      onClick={() => onPick(page.id, version.revisionId)}
                      className={cn(
                        "group relative overflow-hidden rounded-xl border-2 bg-white text-left transition",
                        selected
                          ? "border-v2-primary shadow-lg ring-4 ring-v2-primary/25"
                          : "border-gray-200 hover:border-v2-primary/60 hover:shadow-md",
                        !selected && savingHere && !savingThis && "opacity-50",
                        fresh && "animate-[pulse_0.6s_ease-out_1]",
                      )}
                    >
                      <div
                        className={cn(
                          "relative w-full bg-white",
                          version.orientation === "landscape" ? "aspect-[4/3]" : "aspect-[3/4]",
                        )}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={version.imageUrl}
                          alt=""
                          decoding="async"
                          className={cn(
                            "absolute inset-0 h-full w-full object-contain p-1.5 transition",
                            !selected && "opacity-80 group-hover:opacity-100",
                          )}
                        />
                        <span
                          className={cn(
                            "absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[0.7rem] font-bold tabular-nums shadow-sm",
                            selected ? "bg-v2-primary text-white" : "bg-white/90 text-v2-muted ring-1 ring-gray-200",
                          )}
                          aria-hidden
                        >
                          {i + 1}
                        </span>
                        {savingThis ? (
                          <span className="absolute inset-0 flex items-center justify-center bg-white/60">
                            <Loader2 className="h-6 w-6 animate-spin text-v2-primary" aria-hidden />
                          </span>
                        ) : null}
                      </div>
                      <div
                        className={cn(
                          "flex items-center justify-center gap-1 whitespace-nowrap border-t px-2 py-1.5 text-xs font-semibold",
                          selected
                            ? "border-v2-primary bg-v2-primary text-white"
                            : "border-gray-100 text-v2-muted group-hover:text-v2-primary",
                        )}
                      >
                        {selected ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden />
                            Printing
                          </>
                        ) : savingThis ? (
                          "Switching…"
                        ) : (
                          "Use this one"
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </V2ModalBody>
      <V2ModalActions>
        <button type="button" className="v2-modal-btn v2-modal-btn--primary" onClick={onClose}>
          Done
        </button>
      </V2ModalActions>
    </V2Modal>
  );
}
