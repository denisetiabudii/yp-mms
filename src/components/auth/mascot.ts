import type { CSSProperties } from "react";

/**
 * Maskot: kanvas PNG 512x512, area yang terlihat hanya x 134–357 dan
 * y 32–481 (224x450). Gambar di-crop lewat CSS supaya maskot tampil
 * penuh tanpa perlu mengedit file PNG.
 */
export const MASCOT = {
  canvas: 512,
  x: 134,
  y: 32,
  w: 224,
  h: 450,
};

export const mascotImageStyle: CSSProperties = {
  position: "absolute",
  maxWidth: "none",
  width: `${(MASCOT.canvas / MASCOT.w) * 100}%`,
  height: `${(MASCOT.canvas / MASCOT.h) * 100}%`,
  left: `${-(MASCOT.x / MASCOT.w) * 100}%`,
  top: `${-(MASCOT.y / MASCOT.h) * 100}%`,
};
