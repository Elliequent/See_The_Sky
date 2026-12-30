import { starColour } from './sky.ts';

/** Contrast wanted between the accent and both the night sky and the dark text placed on it. */
const READABLE = 7;
const DARK_TEXT = '#11131a';

const hex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

function luminance(css: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const v = parseInt(css.slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of two "#rrggbb" colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((p, q) => p - q);
  return (high + 0.05) / (low + 0.05);
}

/** The colour of a star as an interface accent, lightened if needed until it is readable. */
export function accentFor(bv: number): string {
  const shown = starColour(bv).map((v) => v ** (1 / 2.2));
  for (let white = 0; white < 1; white += 0.05) {
    const css = hex(shown.map((v) => v + (1 - v) * white));
    if (contrast(css, DARK_TEXT) >= READABLE) return css;
  }
  return '#ffffff';
}
