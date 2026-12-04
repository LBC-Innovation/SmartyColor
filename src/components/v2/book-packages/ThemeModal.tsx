"use client";

import { useState } from "react";
import { Loader2, Palette, RefreshCw } from "lucide-react";
import { V2Modal } from "@/components/v2/ui/V2Modal";
import { useV2Toast } from "@/components/v2/V2Toast";
import { ThemeField, useThemeEditor } from "@/components/v2/book-packages/ThemeEditor";
import { ThemeExamples } from "@/components/v2/book-packages/ThemeExamples";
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
import { REDRAW_ALL, SEEK_STUDIO, SEEK_WIZARD, seekDifficultyLabel } from "@/content/seekAndFind";
import { isError } from "@/lib/api/client";
import { formatCredits } from "@/lib/credits/money";
import { updateProject } from "@/lib/library/client";
import type { SeekAlbumState } from "@/lib/seek/types";
import { track } from "@/lib/track";
import { useAuth } from "@/context/AuthContext";

/** What the studio knows about redrawing every page of the open album. */
export type RedrawAllPages = {
  /** Pages that would be redrawn (every photo with a page). */
  pageCount: number;
  /** Pages whose shown version still hides Seek & Find items. */
  pagesWithItems: number;
  /** What the redraw takes from the wallet, after anything the album's code includes. */
  costCents: number;
  /** Wallet balance; null when unknown. */
  balanceCents: number | null;
  /** Pages are being made right now; a redraw waits until they're done. */
  busy: boolean;
  /** Queues the redraw of every page. */
  onRedraw: () => void;
  /** Opens the add-to-wallet dialog for this shortfall. */
  onAddCredit: (shortfallCents: number) => void;
};

/** The album's theme settings: opened from the album menu and from the package landing. */
export function ThemeModal({
  albumId,
  albumName,
  theme,
  onSaved,
  seek,
  onSeekSaved,
  wordSearch,
  onWordSearchSaved,
  hasPages = false,
  redraw,
  onClose,
}: {
  albumId: string;
  albumName: string;
  theme: string | null;
  /** Called with the new theme (null = removed) once the server has it. */
  onSaved: (theme: string | null) => void;
  /** The album's Seek & Find game; leave out where the studio doesn't know it. */
  seek?: SeekAlbumState | null;
  /** Called with the new game state once the server has it. */
  onSeekSaved?: (seek: SeekAlbumState) => void;
  /** The album's Word Search settings (null = none); leave out where the studio doesn't know them. */
  wordSearch?: WordSearchSettings | null;
  onWordSearchSaved?: (settings: WordSearchSettings | null) => void;
  /** True when the album already has a generated page, so the difficulty can no longer be set. */
  hasPages?: boolean;
  /** Offered inside the open album only, where the pages and the wallet are known. */
  redraw?: RedrawAllPages;
  onClose: () => void;
}) {
  // Word Search is behind a per-account switch (admin > customer > Product access).
  const wordSearchOn = useAuth().user?.features?.wordSearch === true;
  const toast = useV2Toast();
  const [editor, textareaRef] = useThemeEditor({ albumId, initial: theme, where: "settings" });
  const hasText = editor.text.trim().length > 0;
  const [seekChoice, setSeekChoice] = useState<SeekChoice>(seek?.difficulty ?? null);
  const [seekSaving, setSeekSaving] = useState(false);
  const [seekError, setSeekError] = useState<string | null>(null);
  const seekChanged = seek != null && seekChoice !== seek.difficulty;
  // Set once the server says the difficulty is fixed (a page was made since this opened).
  const [lockedNow, setLockedNow] = useState(false);
  const seekLocked = Boolean(seek?.locked) || hasPages || lockedNow;
  const [confirmingOff, setConfirmingOff] = useState(false);
  const [words, setWords] = useState<WordSearchDraft>(() => draftFromSettings(wordSearch, theme));
  const [wordsSaving, setWordsSaving] = useState(false);
  const [wordsError, setWordsError] = useState<string | null>(null);

  async function onSaveWordSearch() {
    const checked = settingsFromDraft(words, theme);
    if (checked.error) {
      setWordsError(checked.error);
      return;
    }
    setWordsSaving(true);
    setWordsError(null);
    const res = await updateProject(albumId, { wordSearch: checked.settings });
    setWordsSaving(false);
    if (isError(res)) {
      setWordsError(res.error.message || WORD_SEARCH.saveFailed);
      return;
    }
    track("word_search_selected", { on: checked.settings ? "yes" : "no", grade: checked.settings?.grade ?? -1, where: "settings" });
    onWordSearchSaved?.(res.data.wordSearch ?? checked.settings);
    toast.success({ message: WORD_SEARCH.saved });
  }
  /** Set when the game or the theme was just turned off here, so the redraw is offered up front. */
  const [justTurnedOff, setJustTurnedOff] = useState<"game" | "theme" | null>(null);
  const [confirmingRedraw, setConfirmingRedraw] = useState(false);

  async function onSaveSeek() {
    if (!seek) return;
    setSeekSaving(true);
    setSeekError(null);
    const res = await updateProject(albumId, { seekDifficulty: seekChoice });
    setSeekSaving(false);
    if (isError(res)) {
      if (res.error.code === "SEEK_LOCKED") {
        setLockedNow(true);
        setSeekChoice(seek.difficulty);
        onSeekSaved?.({ ...seek, locked: true });
        return;
      }
      setSeekError(res.error.message || SEEK_WIZARD.saveFailed);
      return;
    }
    track("seek_selected", { difficulty: seekChoice ?? "none", where: "settings" });
    onSeekSaved?.(res.data.seek ?? { ...seek, difficulty: seekChoice });
    toast.success({ message: SEEK_STUDIO.saved });
  }

  /** Turns the game off for an album whose difficulty is already fixed by its pages. */
  async function onTurnOffSeek() {
    if (!seek) return;
    setSeekSaving(true);
    setSeekError(null);
    const res = await updateProject(albumId, { seekDifficulty: null });
    setSeekSaving(false);
    if (isError(res)) {
      setSeekError(res.error.message || SEEK_WIZARD.saveFailed);
      return;
    }
    track("seek_selected", { difficulty: "none", where: "settings" });
    setConfirmingOff(false);
    setSeekChoice(null);
    setJustTurnedOff("game");
    onSeekSaved?.(res.data.seek ?? { ...seek, difficulty: null, locked: true });
    toast.success({ message: SEEK_STUDIO.turnedOff });
  }

  async function onSave() {
    const result = await editor.save(editor.text);
    if (!result.ok) return;
    onSaved(result.theme);
    toast.success({ message: result.theme ? DESIGN_THEMES.savedSettings : DESIGN_THEMES.removed });
    onClose();
  }

  async function onRemove() {
    const result = await editor.save(null);
    if (!result.ok) return;
    track("theme_removed", { where: "settings" });
    onSaved(null);
    toast.success({ message: DESIGN_THEMES.removed });
    // With pages already made, stay open so their redraw can be offered.
    if (redraw && redraw.pageCount > 0) setJustTurnedOff("theme");
    else onClose();
  }

  function onConfirmRedraw() {
    if (!redraw) return;
    redraw.onRedraw();
    onClose();
  }

  const gameOff = seek != null && seek.difficulty === null;
  const showRedraw = redraw != null && redraw.pageCount > 0;
  const shortfallCents =
    redraw && redraw.balanceCents != null ? Math.max(0, redraw.costCents - redraw.balanceCents) : 0;
  const redrawNotice =
    justTurnedOff === "theme"
      ? REDRAW_ALL.afterThemeOff
      : redraw && gameOff && redraw.pagesWithItems > 0
        ? REDRAW_ALL.afterGameOff(redraw.pagesWithItems)
        : null;

  return (
    <V2Modal
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      icon={<Palette />}
      eyebrow={DESIGN_THEMES.modalEyebrow}
      title={albumName}
      description={DESIGN_THEMES.modalDescription}
    >
      <div className="space-y-4 px-5 pb-6 pt-1 sm:px-7">
        <ThemeExamples />
        <ThemeField editor={editor} textareaRef={textareaRef} />
        <p className="text-xs text-v2-muted">{DESIGN_THEMES.modalNote}</p>
        {seek ? (
          <section aria-labelledby="seek-settings" className="space-y-2 border-t border-gray-100 pt-4">
            <h3 id="seek-settings" className="text-sm font-semibold text-v2-ink">
              {SEEK_WIZARD.heading}
              {seekLocked ? (
                <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-v2-muted">
                  {seekDifficultyLabel(seek.difficulty)}
                </span>
              ) : null}
            </h3>
            {seekLocked ? (
              gameOff ? (
                <p className="text-sm text-v2-muted">{SEEK_STUDIO.offNote}</p>
              ) : confirmingOff ? (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-semibold text-amber-950">{SEEK_STUDIO.turnOffConfirmTitle}</p>
                  <p className="text-sm text-amber-900">{SEEK_STUDIO.turnOffConfirmBody}</p>
                  {seekError ? (
                    <p role="alert" className="text-sm font-medium text-amber-950">
                      {seekError}
                    </p>
                  ) : null}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => void onTurnOffSeek()}
                      disabled={seekSaving}
                      className="v2-btn-primary min-h-11 flex-1"
                    >
                      {seekSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                      {SEEK_STUDIO.turnOffConfirm}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmingOff(false);
                        setSeekError(null);
                      }}
                      disabled={seekSaving}
                      className="v2-btn-outline min-h-11 flex-1"
                    >
                      {SEEK_STUDIO.turnOffCancel}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-v2-muted">{SEEK_STUDIO.locked}</p>
                  <button
                    type="button"
                    onClick={() => setConfirmingOff(true)}
                    className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-v2-link hover:underline"
                  >
                    {SEEK_STUDIO.turnOff}
                  </button>
                </div>
              )
            ) : (
              <>
                <SeekPicker
                  value={seekChoice}
                  onChange={(next) => {
                    setSeekChoice(next);
                    setSeekError(null);
                  }}
                />
                <p className="text-xs text-v2-muted">{SEEK_WIZARD.note}</p>
                {seekError ? (
                  <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    {seekError}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={() => void onSaveSeek()}
                  disabled={seekSaving || !seekChanged}
                  className="v2-btn-primary min-h-11 w-full"
                >
                  {seekSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {SEEK_STUDIO.save}
                </button>
              </>
            )}
            {justTurnedOff === "game" && !redraw ? (
              <p className="text-sm text-v2-muted">{REDRAW_ALL.openAlbum}</p>
            ) : null}
          </section>
        ) : null}
        {wordSearch !== undefined && wordSearchOn ? (
          <section aria-labelledby="word-search-settings" className="space-y-2 border-t border-gray-100 pt-4">
            <h3 id="word-search-settings" className="text-sm font-semibold text-v2-ink">
              {WORD_SEARCH.heading}
            </h3>
            <WordSearchPicker
              value={words}
              albumTheme={theme}
              error={wordsError}
              onChange={(next) => {
                setWords(next);
                setWordsError(null);
              }}
            />
            <p className="text-xs text-v2-muted">{WORD_SEARCH.note}</p>
            <button
              type="button"
              onClick={() => void onSaveWordSearch()}
              disabled={wordsSaving}
              className="v2-btn-primary min-h-11 w-full"
            >
              {wordsSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {WORD_SEARCH.save}
            </button>
          </section>
        ) : null}
        {showRedraw ? (
          <section aria-labelledby="redraw-all" className="space-y-2 border-t border-gray-100 pt-4">
            <h3 id="redraw-all" className="text-sm font-semibold text-v2-ink">
              {REDRAW_ALL.heading}
            </h3>
            {redrawNotice ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {redrawNotice}
              </p>
            ) : (
              <p className="text-sm text-v2-muted">{REDRAW_ALL.intro}</p>
            )}
            {confirmingRedraw ? (
              <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
                <p className="text-sm font-semibold text-v2-ink">{REDRAW_ALL.confirmTitle}</p>
                <p className="text-sm text-v2-ink">
                  {redraw.costCents > 0
                    ? REDRAW_ALL.confirmCharge(redraw.pageCount, formatCredits(redraw.costCents))
                    : REDRAW_ALL.confirmIncluded(redraw.pageCount)}
                  {redraw.costCents > 0 && redraw.balanceCents != null
                    ? ` ${REDRAW_ALL.confirmBalance(formatCredits(redraw.balanceCents))}`
                    : null}
                </p>
                <p className="text-xs text-v2-muted">{REDRAW_ALL.confirmKeep}</p>
                {shortfallCents > 0 ? (
                  <p role="alert" className="text-sm font-medium text-amber-900">
                    {REDRAW_ALL.short(formatCredits(shortfallCents))}
                  </p>
                ) : null}
                <div className="flex flex-col gap-2 sm:flex-row">
                  {shortfallCents > 0 ? (
                    <button
                      type="button"
                      onClick={() => redraw.onAddCredit(shortfallCents)}
                      className="v2-btn-primary min-h-11 flex-1"
                    >
                      {REDRAW_ALL.addCredit}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onConfirmRedraw}
                      disabled={redraw.busy}
                      className="v2-btn-primary min-h-11 flex-1"
                    >
                      {redraw.costCents > 0 ? REDRAW_ALL.confirm(formatCredits(redraw.costCents)) : REDRAW_ALL.confirmFree}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmingRedraw(false)}
                    className="v2-btn-outline min-h-11 flex-1"
                  >
                    {REDRAW_ALL.cancel}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmingRedraw(true)}
                  disabled={redraw.busy}
                  className="v2-btn-outline min-h-11 w-full"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  {REDRAW_ALL.button(redraw.pageCount)}
                </button>
                {redraw.busy ? <p className="text-xs text-v2-muted">{REDRAW_ALL.busy}</p> : null}
              </>
            )}
          </section>
        ) : null}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void onSave()}
            disabled={editor.saving || !hasText}
            className="v2-btn-primary min-h-11 w-full"
          >
            {editor.saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {editor.saving ? DESIGN_THEMES.saving : DESIGN_THEMES.modalSave}
          </button>
          {theme ? (
            <button
              type="button"
              onClick={() => void onRemove()}
              disabled={editor.saving}
              className="inline-flex min-h-11 items-center justify-center px-3 text-sm font-semibold text-v2-link hover:underline"
            >
              {DESIGN_THEMES.modalRemove}
            </button>
          ) : null}
        </div>
      </div>
    </V2Modal>
  );
}
