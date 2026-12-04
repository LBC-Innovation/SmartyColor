"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ImageIcon, Loader2, Palette } from "lucide-react";
import {
  ThemeField,
  useThemeEditor,
} from "@/components/v2/book-packages/ThemeEditor";
import { ThemeExamples } from "@/components/v2/book-packages/ThemeExamples";
import { WizardProgress } from "@/components/v2/book-packages/WizardProgress";
import { SeekPicker, type SeekChoice } from "@/components/v2/seek/SeekPicker";
import {
  WordSearchPicker,
  draftFromSettings,
  settingsFromDraft,
  type WordSearchDraft,
} from "@/components/v2/wordSearch/WordSearchPicker";
import { WORD_SEARCH } from "@/content/wordSearch";
import type { WordSearchSettings } from "@/lib/wordSearch/types";
import { DESIGN_THEMES } from "@/content/marketing";
import {
  SEEK_STUDIO,
  SEEK_WIZARD,
  seekDifficultyLabel,
} from "@/content/seekAndFind";
import { isError } from "@/lib/api/client";
import { updateProject } from "@/lib/library/client";
import type { SeekAlbumState } from "@/lib/seek/types";
import { cn } from "@/lib/cn";
import { track } from "@/lib/track";
import { useAuth } from "@/context/AuthContext";

type Choice = "none" | "theme";

/**
 * Step 3 (step 2 for "Print as you go"): an optional theme for the new album. It reads as a plain choice, "No theme" (picked
 * by default) or "Add a theme", with real examples above it, so nobody thinks a theme is required.
 */
export function ThemeStep({
  albumId,
  initialTheme,
  initialSeek = null,
  seekLocked = false,
  flow = "package",
  onSeekSaved,
  onThemeSaved,
  initialWordSearch = null,
  onWordSearchSaved,
  onDone,
}: {
  albumId: string;
  initialTheme: string | null;
  /** The album's Seek & Find difficulty when the wizard opens (null = no game). */
  initialSeek?: SeekChoice;
  /** True when the difficulty is already fixed (the album has its first page). */
  seekLocked?: boolean;
  /** "pages" is "Print as you go": no Pay step in the progress. */
  flow?: "package" | "pages";
  /**
   * The game was saved. The studio keeps its own copy of the album, so it has to hear about this:
   * otherwise checkout believes the album has no Seek & Find pages until something reloads it.
   */
  onSeekSaved?: (seek: SeekAlbumState) => void;
  /** The theme was saved (same reason as `onSeekSaved`). */
  onThemeSaved?: (theme: string | null) => void;
  /** The album's Word Search settings when the wizard opens (null = none). */
  initialWordSearch?: WordSearchSettings | null;
  /** The word search was saved (same reason as `onSeekSaved`). */
  onWordSearchSaved?: (settings: WordSearchSettings | null) => void;
  /** Leave the wizard for the album. `saved` is true when a theme was stored. */
  onDone: (saved: boolean) => void;
}) {
  const [editor, textareaRef] = useThemeEditor({
    albumId,
    initial: initialTheme,
    where: "wizard",
  });
  // Word Search is behind a per-account switch (admin > customer > Product access).
  const wordSearchOn = useAuth().user?.features?.wordSearch === true;
  const [choice, setChoice] = useState<Choice>(initialTheme ? "theme" : "none");
  const [seek, setSeek] = useState<SeekChoice>(initialSeek);
  const [seekSaving, setSeekSaving] = useState(false);
  const [seekError, setSeekError] = useState<string | null>(null);
  // Also set when the server says the difficulty is fixed.
  const [lockedNow, setLockedNow] = useState(false);
  const locked = seekLocked || lockedNow;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasText = editor.text.trim().length > 0;
  /** The album theme as chosen on this step; the word search can reuse it. */
  const albumTheme = choice === "theme" && hasText ? editor.text.trim() : null;
  const [words, setWords] = useState<WordSearchDraft>(() =>
    draftFromSettings(initialWordSearch, initialTheme),
  );
  const [wordsSaving, setWordsSaving] = useState(false);
  const [wordsError, setWordsError] = useState<string | null>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  function choose(next: Choice) {
    setChoice(next);
    editor.setError(null);
    if (next === "theme")
      requestAnimationFrame(() => textareaRef.current?.focus());
  }

  /** Saves the word search once the theme is stored (it may reuse the theme). False on failure. */
  async function saveWordSearch(): Promise<boolean> {
    if (!wordSearchOn) return true;
    const { settings } = settingsFromDraft(words, albumTheme);
    if (JSON.stringify(settings) === JSON.stringify(initialWordSearch ?? null))
      return true;
    setWordsSaving(true);
    const res = await updateProject(albumId, { wordSearch: settings });
    setWordsSaving(false);
    if (isError(res)) {
      setWordsError(res.error.message || WORD_SEARCH.saveFailed);
      return false;
    }
    track("word_search_selected", {
      on: settings ? "yes" : "no",
      grade: settings?.grade ?? -1,
      where: "wizard",
    });
    onWordSearchSaved?.(res.data.wordSearch ?? settings);
    return true;
  }

  async function onPrimary() {
    // Checked first, so nothing is saved while the word search still needs a topic.
    const wordCheck = settingsFromDraft(words, albumTheme);
    if (wordSearchOn && wordCheck.error) {
      setWordsError(wordCheck.error);
      return;
    }
    // The game and the theme save on their own: either can be set without the other.
    if (!locked && seek !== initialSeek) {
      setSeekSaving(true);
      setSeekError(null);
      const res = await updateProject(albumId, { seekDifficulty: seek });
      setSeekSaving(false);
      if (isError(res)) {
        if (res.error.code === "SEEK_LOCKED") {
          setLockedNow(true);
          setSeek(initialSeek);
          return;
        }
        setSeekError(res.error.message || SEEK_WIZARD.saveFailed);
        return;
      }
      track("seek_selected", { difficulty: seek ?? "none", where: "wizard" });
      onSeekSaved?.(
        res.data.seek ?? { difficulty: seek, title: null, locked: false },
      );
    }
    if (choice === "none" || !hasText) {
      track("theme_skipped", { where: "wizard" });
      if (!(await saveWordSearch())) return;
      onDone(false);
      return;
    }
    const result = await editor.save(editor.text);
    if (result.ok) {
      onThemeSaved?.(result.theme ?? null);
      if (!(await saveWordSearch())) return;
      onDone(true);
    }
  }

  const options: {
    id: Choice;
    title: string;
    sub: string;
    Icon: typeof Palette;
  }[] = [
    {
      id: "none",
      title: DESIGN_THEMES.choiceNone,
      sub: DESIGN_THEMES.choiceNoneSub,
      Icon: ImageIcon,
    },
    {
      id: "theme",
      title: DESIGN_THEMES.choiceTheme,
      sub: DESIGN_THEMES.choiceThemeSub,
      Icon: Palette,
    },
  ];

  const saving = editor.saving || seekSaving || wordsSaving;
  const primaryLabel = saving
    ? DESIGN_THEMES.saving
    : choice === "theme" && hasText
      ? DESIGN_THEMES.use
      : DESIGN_THEMES.continue;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-32 pt-6 sm:px-6 sm:pb-12">
      <WizardProgress
        step={flow === "pages" ? 2 : 3}
        flow={flow}
        className="mb-5"
      />
      <div className="v2-panel p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="v2-brand-title text-2xl text-v2-ink outline-none sm:text-3xl"
          >
            {DESIGN_THEMES.title}
          </h1>
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-v2-muted">
            {DESIGN_THEMES.optionalBadge}
          </span>
        </div>
        <p className="mt-1 text-sm text-v2-muted">{DESIGN_THEMES.subtitle}</p>

        <ThemeExamples
          className="mt-5"
          variant={choice === "none" ? "plain" : "theme"}
        />

        <div
          role="radiogroup"
          aria-label={DESIGN_THEMES.choiceLabel}
          className="mt-6 grid gap-3 sm:grid-cols-2"
        >
          {options.map(({ id, title, sub, Icon }) => {
            const selected = choice === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => choose(id)}
                className={cn(
                  "flex min-h-11 items-start gap-3 rounded-2xl border-2 p-4 text-left transition",
                  selected
                    ? "border-v2-primary bg-v2-primary-light/50"
                    : "border-gray-200 bg-white hover:border-v2-primary/40",
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                    selected
                      ? "bg-v2-primary text-white"
                      : "bg-gray-100 text-v2-muted",
                  )}
                  aria-hidden
                >
                  {selected ? (
                    <Check className="h-4 w-4" strokeWidth={3} />
                  ) : (
                    <Icon className="h-4 w-4" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-v2-ink">
                    {title}
                  </span>
                  <span className="block text-sm text-v2-muted">{sub}</span>
                </span>
              </button>
            );
          })}
        </div>

        {choice === "theme" ? (
          <div className="mt-5">
            <ThemeField editor={editor} textareaRef={textareaRef} />
          </div>
        ) : null}

        <section
          aria-labelledby="seek-heading"
          className="mt-8 border-t border-gray-100 pt-6"
        >
          <h2 id="seek-heading" className="text-lg font-semibold text-v2-ink">
            {SEEK_WIZARD.heading}
          </h2>
          {locked ? (
            <>
              <p className="mt-1 text-sm font-medium text-v2-ink">
                {seekDifficultyLabel(initialSeek)}
              </p>
              <p className="mt-1 text-sm text-v2-muted">{SEEK_STUDIO.locked}</p>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-v2-muted">{SEEK_WIZARD.intro}</p>
              <div className="mt-3">
                <SeekPicker
                  value={seek}
                  onChange={(next) => {
                    setSeek(next);
                    setSeekError(null);
                  }}
                />
              </div>
              <p className="mt-2 text-xs text-v2-muted">{SEEK_WIZARD.note}</p>
            </>
          )}
          {seekError ? (
            <p
              role="alert"
              className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              {seekError}
            </p>
          ) : null}
        </section>

        {wordSearchOn ? (
          <section
            aria-labelledby="word-search-heading"
            className="mt-8 border-t border-gray-100 pt-6"
          >
            <h2
              id="word-search-heading"
              className="text-lg font-semibold text-v2-ink"
            >
              {WORD_SEARCH.heading}
            </h2>
            <p className="mb-3 mt-1 text-sm text-v2-muted">
              {WORD_SEARCH.intro}
            </p>
            <WordSearchPicker
              value={words}
              albumTheme={albumTheme}
              error={wordsError}
              onChange={(next) => {
                setWords(next);
                setWordsError(null);
              }}
            />
          </section>
        ) : null}

        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:static sm:z-auto sm:mt-6 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
          <div className="mx-auto max-w-3xl">
            <button
              type="button"
              onClick={() => void onPrimary()}
              disabled={saving}
              className="v2-btn-primary min-h-12 w-full text-base"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : null}
              {primaryLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
