export type VisionCostOperation =
  | "photoToColoring"
  | "correctPhotoColoring"
  | "photoToPortrait"
  | "generateImage"
  | "refine"
  | "storybookPhotoChat"
  | "storybookGenerate"
  /** Seek & Find: drawing a library item's reference image (admin script). */
  | "seekLibraryGenerate"
  /** Seek & Find: checking that a page's hidden items are on it. */
  | "seekVerify"
  /** Seek & Find: redrawing a page because an item was missing. */
  | "seekRetry"
  /** Word Search: the album's word bank (one small text call per theme and reading level). */
  | "wordSearchWords";

export type ModelRateSnapshot = {
  modelId: string;
  inputUsdPerMTok: number;
  outputTextUsdPerMTok: number;
  outputImageUsdPerMTok: number | null;
  /** Separate rate for image input tokens (OpenAI); input uses inputUsdPerMTok when absent. */
  inputImageUsdPerMTok?: number | null;
  source: "google-pricing" | "openai-pricing" | "fallback";
};

export type VisionUsageEvent = {
  id: string;
  at: string;
  operation: VisionCostOperation;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  inputCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
  hasImageOutput: boolean;
};

export type VisionErrorKind =
  | "billing"
  | "quota"
  | "auth"
  | "safety"
  | "other";

/** A failed vision API call (billing, quota, auth, safety block, …). */
export type VisionErrorEvent = {
  id: string;
  at: string;
  operation: VisionCostOperation;
  modelId: string;
  kind: VisionErrorKind;
  httpStatus: number | null;
  message: string;
};

export type VisionCostSessionSnapshot = {
  sessionId: string;
  startedAt: string;
  ratesFetchedAt: string | null;
  ratesSource: string | null;
  modelRates: ModelRateSnapshot[];
  events: VisionUsageEvent[];
  errors: VisionErrorEvent[];
  totals: {
    inputTokens: number;
    outputTokens: number;
    inputCostUsd: number;
    outputCostUsd: number;
    totalCostUsd: number;
    callCount: number;
    errorCount: number;
  };
  logFilePath: string;
};
