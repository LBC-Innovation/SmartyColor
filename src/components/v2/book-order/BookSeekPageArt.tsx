/**
 * A Seek & Find front page as it prints: the server draws it from the items found on the versions
 * being printed (see `useSeekFront`), with a placeholder where the answer-key QR code goes.
 */
export function BookSeekPageArt({ previewUrl }: { previewUrl?: string }) {
  if (!previewUrl) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center px-2 text-center text-v2-muted">
        <p className="text-xs font-semibold">Seek &amp; Find page</p>
        <p className="mt-0.5 text-[10px] leading-tight">Listing the items hidden in your book…</p>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a data URL made on the server, not a hosted image
    <img src={previewUrl} alt="Seek and Find front page" className="h-full w-full object-contain" draggable={false} />
  );
}
