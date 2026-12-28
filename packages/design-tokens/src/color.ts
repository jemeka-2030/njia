/**
 * WCAG 2.x colour maths. All functions take sRGB hex colours.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Rgba extends Rgb {
  a: number;
}

const HEX_6 = /^#([0-9a-f]{6})$/i;
const HEX_8 = /^#([0-9a-f]{8})$/i;
const HEX_3 = /^#([0-9a-f]{3})$/i;

export function hexToRgb(hex: string): Rgb {
  const h = hex.trim();
  const m6 = HEX_6.exec(h);
  if (m6) {
    const n = parseInt(m6[1], 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
  }
  const m3 = HEX_3.exec(h);
  if (m3) {
    const [r, g, b] = m3[1].split('').map((c) => parseInt(c + c, 16));
    return { r, g, b };
  }
  throw new Error(`Unsupported colour '${hex}': expected #RRGGBB or #RGB`);
}

/** Parses #RRGGBBAA; returns alpha in 0..1. */
export function hexToRgba(hex: string): Rgba {
  const h = hex.trim();
  const m8 = HEX_8.exec(h);
  if (m8) {
    const n = parseInt(m8[1], 16);
    return { r: (n >>> 24) & 0xff, g: (n >>> 16) & 0xff, b: (n >>> 8) & 0xff, a: (n & 0xff) / 0xff };
  }
  return { ...hexToRgb(h), a: 1 };
}

function channel(value: number): number {
  const c = value / 0xff;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance (0..1). */
export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** WCAG contrast ratio, 1..21. Order-independent. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(hexToRgb(a));
  const lb = relativeLuminance(hexToRgb(b));
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Blends a translucent colour over an opaque backdrop and returns the resulting #RRGGBB. */
export function flatten(foreground: string, backdrop: string): string {
  const f = hexToRgba(foreground);
  const bg = hexToRgb(backdrop);
  const mix = (fg: number, bg: number) => Math.round(fg * f.a + bg * (1 - f.a));
  return (
    '#' +
    [mix(f.r, bg.r), mix(f.g, bg.g), mix(f.b, bg.b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function isHex(colour: string): boolean {
  return HEX_6.test(colour.trim()) || HEX_3.test(colour.trim());
}
