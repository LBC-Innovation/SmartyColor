"use client";

import { useState } from "react";
import { Loader2, Palette } from "lucide-react";
import { V2Modal } from "@/components/v2/ui/V2Modal";
import { useV2Toast } from "@/components/v2/V2Toast";
import { ThemeField, useThemeEditor } from "@/components/v2/book-packages/ThemeEditor";
import { ThemeExamples } from "@/components/v2/book-packages/ThemeExamples";
import { SeekPicker, type SeekChoice } from "@/components/v2/seek/SeekPicker";
import { DESIGN_THEMES } from "@/content/marketing";
import { SEEK_STUDIO, SEEK_WIZARD, seekDifficultyLabel } from "@/content/seekAndFind";
import { isError } from "@/lib/api/client";
import { updateProject } from "@/lib/library/client";
import type { SeekAlbumState } from "@/lib/seek/types";
import { track } from "@/lib/track";

/** The album's theme settings: opened from the album menu and from the package landing. */
export function ThemeModal({
  albumId,
  albumName,
  theme,
  onSaved,
  seek,
  onSeekSaved,
  hasPages = false,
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
  /** True when the album already has a generated page, so the difficulty can no longer be set. */
  hasPages?: boolean;
  onClose: () => void;
}) {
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
    onClose();
  }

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
              <p className="text-sm text-v2-muted">{SEEK_STUDIO.locked}</p>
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
