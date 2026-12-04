"use client";

import { Check, Grid3x3, ImageIcon } from "lucide-react";
import { WORD_SEARCH } from "@/content/wordSearch";
import { cn } from "@/lib/cn";
import {
  WORD_SEARCH_GRADES,
  WORD_THEME_MAX_CHARS,
  gradeLabel,
  type WordSearchGrade,
  type WordSearchSettings,
} from "@/lib/wordSearch/types";

/** What the picker is editing: on/off, plus the fields kept while it's off so they come back. */
export type WordSearchDraft = {
  on: boolean;
  /** "album" reuses the album's design theme; "own" uses `ownTheme`. */
  words: "album" | "own";
  ownTheme: string;
  grade: WordSearchGrade;
  answerKey: boolean;
};

export function draftFromSettings(settings: WordSearchSettings | null | undefined, albumTheme: string | null): WordSearchDraft {
  return {
    on: Boolean(settings),
    words: settings?.wordTheme ? "own" : albumTheme ? "album" : "own",
    ownTheme: settings?.wordTheme ?? "",
    grade: settings?.grade ?? 3,
    answerKey: settings?.answerKey ?? true,
  };
}

/**
 * The settings to save, or an error message to show. With no album theme, the customer must
 * type what the words are about; with one, reusing it is the default.
 */
export function settingsFromDraft(
  draft: WordSearchDraft,
  albumTheme: string | null,
): { settings: WordSearchSettings | null; error: string | null } {
  if (!draft.on) return { settings: null, error: null };
  const own = draft.ownTheme.trim();
  const useAlbum = draft.words === "album" && Boolean(albumTheme);
  if (!useAlbum && !own) return { settings: null, error: WORD_SEARCH.needsTheme };
  return { settings: { wordTheme: useAlbum ? null : own, grade: draft.grade, answerKey: draft.answerKey }, error: null };
}

function Choice({
  selected,
  disabled,
  onClick,
  title,
  sub,
  Icon,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
  sub: string;
  Icon: typeof Grid3x3;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-h-11 items-start gap-3 rounded-2xl border-2 p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50",
        selected ? "border-v2-primary bg-v2-primary-light/50" : "border-gray-200 bg-white hover:border-v2-primary/40",
      )}
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
          selected ? "bg-v2-primary text-white" : "bg-gray-100 text-v2-muted",
        )}
        aria-hidden
      >
        {selected ? <Check className="h-4 w-4" strokeWidth={3} /> : <Icon className="h-4 w-4" />}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-v2-ink">{title}</span>
        <span className="block text-sm text-v2-muted">{sub}</span>
      </span>
    </button>
  );
}

/**
 * Word Search choices: off / on, then what the words are about (the album theme by default when
 * there is one), the reading level (Kindergarten to Grade 8), and the answer key.
 */
export function WordSearchPicker({
  value,
  onChange,
  albumTheme,
  error,
}: {
  value: WordSearchDraft;
  onChange: (next: WordSearchDraft) => void;
  /** The album's design theme as currently chosen (null = none). */
  albumTheme: string | null;
  error?: string | null;
}) {
  const set = (patch: Partial<WordSearchDraft>) => onChange({ ...value, ...patch });
  // Without an album theme the words must have their own.
  const words = albumTheme ? value.words : "own";
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={WORD_SEARCH.groupLabel} className="grid gap-2 sm:grid-cols-2">
        <Choice selected={!value.on} onClick={() => set({ on: false })} title={WORD_SEARCH.off.title} sub={WORD_SEARCH.off.sub} Icon={ImageIcon} />
        <Choice selected={value.on} onClick={() => set({ on: true })} title={WORD_SEARCH.on.title} sub={WORD_SEARCH.on.sub} Icon={Grid3x3} />
      </div>

      {value.on ? (
        <div className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4">
          <fieldset>
            <legend className="text-sm font-semibold text-v2-ink">{WORD_SEARCH.wordsLabel}</legend>
            <div role="radiogroup" aria-label={WORD_SEARCH.wordsLabel} className="mt-2 grid gap-2 sm:grid-cols-2">
              <Choice
                selected={words === "album"}
                disabled={!albumTheme}
                onClick={() => set({ words: "album" })}
                title={WORD_SEARCH.useAlbumTheme}
                sub={albumTheme ? WORD_SEARCH.albumThemeSub(albumTheme) : "Add an album theme above to use it."}
                Icon={ImageIcon}
              />
              <Choice
                selected={words === "own"}
                onClick={() => set({ words: "own" })}
                title={WORD_SEARCH.ownTheme}
                sub="Type a topic for the words."
                Icon={Grid3x3}
              />
            </div>
            {words === "own" ? (
              <input
                type="text"
                value={value.ownTheme}
                maxLength={WORD_THEME_MAX_CHARS}
                onChange={(e) => set({ ownTheme: e.target.value, words: "own" })}
                placeholder={WORD_SEARCH.ownThemePlaceholder}
                aria-label={WORD_SEARCH.wordsLabel}
                className="mt-2 min-h-11 w-full rounded-xl border border-gray-300 px-3 text-base text-v2-ink focus:border-v2-primary focus:outline-none"
              />
            ) : null}
          </fieldset>

          <label className="block">
            <span className="text-sm font-semibold text-v2-ink">{WORD_SEARCH.gradeLabel}</span>
            <select
              value={value.grade}
              onChange={(e) => set({ grade: Number(e.target.value) as WordSearchGrade })}
              className="mt-2 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base text-v2-ink focus:border-v2-primary focus:outline-none"
            >
              {WORD_SEARCH_GRADES.map((g) => (
                <option key={g} value={g}>
                  {gradeLabel(g)}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-v2-muted">{WORD_SEARCH.gradeHint}</span>
          </label>

          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={value.answerKey}
              onChange={(e) => set({ answerKey: e.target.checked })}
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--v2-primary,#6d28d9)]"
            />
            <span>
              <span className="block text-sm font-semibold text-v2-ink">{WORD_SEARCH.answerKey}</span>
              <span className="block text-xs text-v2-muted">{WORD_SEARCH.answerKeySub}</span>
            </span>
          </label>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {error}
        </p>
      ) : null}
    </div>
  );
}
