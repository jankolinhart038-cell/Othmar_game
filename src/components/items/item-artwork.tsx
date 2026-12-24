"use client";

import Image from "next/image";
import { useState } from "react";

const PLACEHOLDER_IMAGE = "/assets/placeholder.png";

type ArtworkError = {
  source: string;
  placeholderFailed: boolean;
};

export function ItemArtwork({
  src,
  alt = "",
  size = 68,
  loading = "lazy",
}: {
  src?: string | null;
  alt?: string;
  size?: number;
  loading?: "eager" | "lazy";
}) {
  const artworkSrc = src ?? PLACEHOLDER_IMAGE;
  const [error, setError] = useState<ArtworkError | null>(null);
  const sourceFailed = error?.source === artworkSrc;
  const displaySrc = sourceFailed ? PLACEHOLDER_IMAGE : artworkSrc;
  const placeholderFailed = sourceFailed && error.placeholderFailed;

  function handleImageError() {
    if (displaySrc !== PLACEHOLDER_IMAGE) {
      setError({ source: artworkSrc, placeholderFailed: false });
    } else {
      setError({ source: artworkSrc, placeholderFailed: true });
    }
  }

  return (
    <span
      className="item-artwork"
      aria-hidden={alt ? undefined : true}
      style={{ width: size, height: size }}
    >
      {placeholderFailed && displaySrc === PLACEHOLDER_IMAGE ? (
        <span
          className="item-artwork-fallback"
          aria-hidden={alt ? undefined : true}
          aria-label={alt || undefined}
          role={alt ? "img" : undefined}
        >
          ✦
        </span>
      ) : (
        <Image
          src={displaySrc}
          alt={alt}
          width={size}
          height={size}
          loading={loading}
          onError={handleImageError}
        />
      )}
    </span>
  );
}
