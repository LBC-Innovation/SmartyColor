"use client";

import { Check, Search } from "lucide-react";
import { SEEK_WIZARD } from "@/content/seekAndFind";
import { cn } from "@/lib/cn";
import { SEEK_DIFFICULTIES, type SeekDifficulty } from "@/lib/seek/types";

export type SeekChoice = SeekDifficulty | null;

/**
 * The four Seek & Find choices as a radiogroup: No game, Easy, Medium, Challenging. Used by the
 * new-album wizard and the album's settings. `disabled` shows the choice but keeps it fixed.
 */
export function SeekPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: SeekChoice;
  onChange: (next: SeekChoice) => void;
  disabled?: boolean;
}) {
  const options: { id: SeekChoice; title: string; sub: string }[] = [
    { id: null, title: SEEK_WIZARD.none.title, sub: SEEK_WIZARD.none.sub },
    ...SEEK_DIFFICULTIES.map((d) => ({ id: d as SeekChoice, title: SEEK_WIZARD.options[d].title, sub: SEEK_WIZARD.options[d].sub })),
  ];
  return (
    <div role="radiogroup" aria-label={SEEK_WIZARD.groupLabel} className="grid gap-2 sm:grid-cols-2">
      {options.map(({ id, title, sub }) => {
        const selected = value === id;
        return (
          <button
            key={id ?? "none"}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(id)}
            className={cn(
              "flex min-h-11 items-start gap-3 rounded-2xl border-2 p-3 text-left transition disabled:cursor-not-allowed",
              selected ? "border-v2-primary bg-v2-primary-light/50" : "border-gray-200 bg-white hover:border-v2-primary/40",
              disabled && !selected && "opacity-50",
            )}
          >
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                selected ? "bg-v2-primary text-white" : "bg-gray-100 text-v2-muted",
              )}
              aria-hidden
            >
              {selected ? <Check className="h-4 w-4" strokeWidth={3} /> : <Search className="h-4 w-4" />}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold text-v2-ink">{title}</span>
              <span className="block text-sm text-v2-muted">{sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
