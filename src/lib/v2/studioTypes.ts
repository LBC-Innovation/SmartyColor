import type { Orientation, PrintPrefs } from "@/lib/print/settings";
import type { WordSearchSettings } from "@/lib/wordSearch/types";
import type { PhotoLayout } from "@/lib/photo/orientation";
import type { SeekAlbumState, SeekCheck } from "@/lib/seek/types";
import type { GeneratedSheet, SheetVersion } from "@/lib/session/types";
import type { StudioLayoutMode } from "@/components/v2/V2StudioLayoutToggle";
import {
  defaultStoryFields,
  type PhotoCropRect,
  type StoryChatMessage,
  type StoryPrintArtMode,
  type V2GeneratedStory,
  type V2StoryBookPhase,
} from "@/lib/v2/storybookTypes";

/** Facts about the uploaded image, measured once at ingest. Immutable, unlike printPrefs. */
export type V2PhotoImageMeta = {
  width: number;
  height: number;
  orientation: Orientation;
  aspectRatio: PhotoLayout["aspectRatio"];
};

export function photoImageMeta(layout: PhotoLayout): V2PhotoImageMeta {
  return {
    width: layout.width,
    height: layout.height,
    orientation: layout.orientation,
    aspectRatio: layout.aspectRatio,
  };
}

/** Orientation of the photo itself; image meta wins, older entries fall back to printPrefs. */
export function photoOrientation(photo: {
  image?: V2PhotoImageMeta;
  printPrefs: Pick<PrintPrefs, "orientation">;
}): Orientation {
  return photo.image?.orientation ?? photo.printPrefs.orientation;
}

/** printPrefs for API calls, with orientation taken from the measured image. */
export function photoPrintPrefs(photo: { image?: V2PhotoImageMeta; printPrefs: PrintPrefs }): PrintPrefs {
  return { ...photo.printPrefs, orientation: photoOrientation(photo) };
}

type VersionedPhoto = {
  image?: V2PhotoImageMeta;
  printPrefs: PrintPrefs;
  sheet?: GeneratedSheet | null;
  sheetRevisions?: SheetVersion[];
  activeRevisionId?: string | null;
};

/** The version the studio is showing: the chosen one, else the newest. */
export function activeSheetVersion(photo: VersionedPhoto): SheetVersion | null {
  const revisions = photo.sheetRevisions ?? [];
  return (
    revisions.find((revision) => revision.id === photo.activeRevisionId) ??
    revisions[revisions.length - 1] ??
    null
  );
}

/**
 * The photo version behind what is showing: the active version when it is a
 * portrait photo, or the one the active sheet was drawn from. Null means the
 * uploaded photo.
 */
export function activeSourceVersion(photo: VersionedPhoto): SheetVersion | null {
  const active = activeSheetVersion(photo);
  if (!active) return null;
  if (active.kind === "photo") return active;
  if (!active.sourceRevisionId) return null;
  return (photo.sheetRevisions ?? []).find((revision) => revision.id === active.sourceRevisionId) ?? null;
}

/** Orientation of the active version, which a portrait version turns away from the photo's own. */
export function activeVersionOrientation(photo: VersionedPhoto): Orientation {
  return activeSheetVersion(photo)?.orientation ?? photoOrientation(photo);
}

/** printPrefs for printing or editing the active version. */
export function activeVersionPrintPrefs(photo: VersionedPhoto): PrintPrefs {
  return { ...photo.printPrefs, orientation: activeVersionOrientation(photo) };
}

/** Where a cover-cropped thumbnail should anchor: faces sit high in portraits. */
export function photoThumbObjectPosition(photo: {
  image?: V2PhotoImageMeta;
  printPrefs?: Pick<PrintPrefs, "orientation">;
}): "top" | "center" {
  const orientation = photo.image?.orientation ?? photo.printPrefs?.orientation;
  return orientation === "portrait" ? "top" : "center";
}

/** Where a photo lives when the user is signed in. Absent for guest (local-only) entries. */
export type V2RemotePhoto = {
  photoId: string;
  projectId: string;
  storagePath: string;
};

export type V2PhotoEntry = {
  id: string;
  /**
   * Full-size original. Cloud entries hold a cached object URL, or the short-lived signed URL
   * until the bytes are on this device. Only the selected photo's are downloaded up front (see
   * `resolveLibraryImages`); the rest download when something needs their pixels.
   */
  previewUrl: string;
  /** Cloud entries: short-lived URL for a small resized copy of the original, for tiles. */
  thumbUrl?: string;
  /** Cloud entries: short-lived URL for a screen-sized copy of the original (see `screenSrc`). */
  displayUrl?: string;
  /**
   * Base64 data URL of the original — guests only. Cloud entries keep this
   * empty and are addressed by `remote.photoId`; their bytes live in the
   * image cache behind `previewUrl`.
   */
  photoDataUrl: string;
  remote?: V2RemotePhoto;
  /** False for a photo someone else added to an album shared with this user. */
  canDelete?: boolean;
  /** Set for every photo added since image metadata was introduced; older entries fall back to printPrefs. */
  image?: V2PhotoImageMeta;
  printPrefs: PrintPrefs;
  sheet: GeneratedSheet | null;
  sheetRevisions?: SheetVersion[];
  activeRevisionId?: string | null;
  /** Cloud entries: AI edits already applied to this sheet (the first few are free). */
  editCount?: number;
  /** Cloud entries: Seek & Find items hidden on this photo's page. */
  seekItemIds?: string[];
  /** Cloud entries: the Seek & Find vision check of each version, by version id. */
  seekChecks?: Record<string, SeekCheck | null>;
  generating: boolean;
  correcting?: boolean;
  /** ISO timestamp for story timeline ordering */
  capturedAt?: string;
  fileName?: string;
  userCaption?: string;
  chatMessages?: StoryChatMessage[];
  photoSummary?: string | null;
  crop?: PhotoCropRect | null;
};

export type V2StudioSnapshot = {
  photos: V2PhotoEntry[];
  selectedId: string | null;
  studioLayout: StudioLayoutMode;
  tripNarrative: string;
  familyContext: string;
  generatedStory: V2GeneratedStory | null;
  printArtMode: StoryPrintArtMode;
  storyPhase: V2StoryBookPhase;
};

export function emptyV2StudioSnapshot(): V2StudioSnapshot {
  return {
    photos: [],
    selectedId: null,
    studioLayout: "both",
    ...defaultStoryFields(),
  };
}

export type V2ProjectMeta = {
  id: string;
  name: string;
  updatedAt: string;
  photoCount: number;
  /** Cloud albums only: "contributor" when someone else shared it with this user. */
  role?: "owner" | "contributor";
  /** Who shared the album (contributor rows). */
  ownerName?: string | null;
  /** How many people this user has invited to the album (owner rows). */
  sharedCount?: number;
  /** Cloud albums: a thumbnail of the first photo, when the list was fetched with previews. */
  coverUrl?: string | null;
  /** Cloud albums: the design theme new pages are drawn in. Never sent to analytics. */
  designTheme?: string | null;
  /** Cloud albums: the Seek & Find game (difficulty null = none). */
  seek?: SeekAlbumState | null;
  /** Cloud albums: Word Search settings (null = none). */
  wordSearch?: WordSearchSettings | null;
};

export type V2ProjectsMeta = {
  activeProjectId: string;
  projects: V2ProjectMeta[];
};

export type V2StudioBootstrap = {
  meta: V2ProjectsMeta;
  session: V2StudioSnapshot;
};

export function normalizeV2SheetRevisions(photo: V2PhotoEntry): SheetVersion[] {
  if (photo.sheetRevisions && photo.sheetRevisions.length > 0) {
    return photo.sheetRevisions;
  }
  if (photo.sheet) {
    return [
      {
        id: `${photo.id}-rev-1`,
        createdAt: "",
        sheet: photo.sheet,
      },
    ];
  }
  return [];
}
