"use client";

import { useState } from "react";

type Ring = { key: string; box: [number, number, number, number]; visible: boolean; dim: boolean };

type Props = {
  imageUrl: string | null;
  rotation: 0 | 90 | 180 | 270;
  mirrored: boolean;
  alt: string;
  rings: Ring[];
};

/** US Letter portrait, used until the image reports its real shape. */
const DEFAULT_ASPECT = 8.5 / 11;

/**
 * A printed sheet with circles drawn over the hidden items. The image and its rings sit in one
 * box that is mirrored and rotated together, so the 0..1 boxes (measured on the stored image)
 * line up however the sheet was printed.
 */
export function AnswerSheet({ imageUrl, rotation, mirrored, alt, rings }: Props) {
  // Width / height of the stored image.
  const [aspect, setAspect] = useState(DEFAULT_ASPECT);
  const sideways = rotation === 90 || rotation === 270;
  // Print mirrors the rotated sheet (point -> mirror(rotate(p))). CSS applies the rightmost function first,
  // so a mirrored sheet is written "scaleX(-1) rotate(R)".
  const rotate = rotation ? `rotate(${rotation}deg)` : "";
  const transform = (mirrored ? `scaleX(-1) ${rotate}` : rotate).trim();

  if (!imageUrl) {
    return <p className="rounded-xl bg-gray-100 p-6 text-center text-sm text-v2-muted">This page&apos;s picture isn&apos;t available.</p>;
  }

  const inner = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt={alt}
        className="block h-full w-full select-none"
        draggable={false}
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (w > 0 && h > 0) setAspect(w / h);
        }}
      />
      {rings.map((ring) => {
        const [x, y, w, h] = ring.box;
        // Grow small boxes a little so the circle surrounds the item instead of cutting into it.
        const padX = Math.max(0.01, w * 0.12);
        const padY = Math.max(0.01, h * 0.12);
        return (
          <span
            key={ring.key}
            aria-hidden
            className="pointer-events-none absolute rounded-[50%] border-[3px] border-[#e5484d] bg-[#e5484d]/10 shadow-[0_0_0_2px_rgba(255,255,255,0.9)] transition-opacity duration-200"
            style={{
              left: `${(x - padX) * 100}%`,
              top: `${(y - padY) * 100}%`,
              width: `${(w + padX * 2) * 100}%`,
              height: `${(h + padY * 2) * 100}%`,
              opacity: ring.visible ? (ring.dim ? 0.35 : 1) : 0,
            }}
          />
        );
      })}
    </>
  );

  return (
    <div
      className="relative mx-auto w-full overflow-hidden rounded-lg bg-white"
      style={{ aspectRatio: sideways ? 1 / aspect : aspect }}
    >
      {sideways ? (
        <div
          className="absolute left-1/2 top-1/2"
          style={{ width: `${aspect * 100}%`, aspectRatio: aspect, transform: `translate(-50%, -50%) ${transform}` }}
        >
          {inner}
        </div>
      ) : (
        <div className="absolute inset-0" style={{ transform: transform || undefined }}>
          {inner}
        </div>
      )}
    </div>
  );
}
