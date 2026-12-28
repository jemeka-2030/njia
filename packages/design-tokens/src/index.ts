/**
 * Wayline design tokens — typed access, theme resolution and generators.
 *
 * `tokens.json` in the package root is the single source of truth. Nothing in
 * this file hard-codes a colour, size or duration; everything is read from it.
 */
import rawTokens from '../tokens.json';

export const tokens = rawTokens;
export type Tokens = typeof rawTokens;
export type ThemeName = keyof Tokens['themes'];

/** Flattens the token tree into dot-paths, e.g. "color.surface.paper". */
export function flattenTokens(object: unknown, prefix = ''): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(object as Record<string, unknown>)) {
    if (key.startsWith('$')) continue; // editor-only annotations
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flattenTokens(value, path));
    } else {
      out[path] = value as string | number | boolean;
    }
  }
  return out;
}

/** Resolves a dot-path such as "color.surface.paper" to a leaf value. */
export function resolvePath<T = string>(path: string): T {
  const leaf = path
    .split('.')
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], tokens);
  if (leaf === undefined) throw new Error(`Unknown token path '${path}'`);
  return leaf as T;
}

/** A theme with every colour resolved to a concrete hex value. */
export interface ResolvedTheme {
  name: ThemeName;
  label: string;
  hours: readonly [number, number];
  surfacePrimary: string;
  surfaceElevated: string;
  textPrimary: string;
  textSecondary: string;
  /** Decorative divider — never the sole indicator of meaning. */
  border: string;
  /** Boundary for controls and inputs; ≥ 3:1 on every surface. */
  borderStrong: string;
  ribbon: string;
  attention: string;
  emergency: string;
  info: string;
  onRibbon: string;
}

export function theme(name: ThemeName): ResolvedTheme {
  const t = tokens.themes[name];
  if (!t) throw new Error(`Unknown theme '${name}'`);
  return {
    name,
    label: t.label,
    hours: (t.hours.length === 2 ? t.hours : [0, 24]) as unknown as readonly [number, number],
    surfacePrimary: resolvePath(t.surfacePrimary),
    surfaceElevated: resolvePath(t.surfaceElevated),
    textPrimary: resolvePath(t.textPrimary),
    textSecondary: resolvePath(t.textSecondary),
    border: resolvePath(t.border),
    borderStrong: resolvePath(t.borderStrong),
    ribbon: resolvePath(t.ribbon),
    attention: resolvePath(t.attention),
    emergency: resolvePath(t.emergency),
    info: resolvePath(t.info),
    onRibbon: resolvePath(t.onRibbon),
  };
}

export const themeNames = Object.keys(tokens.themes) as ThemeName[];

/**
 * Picks the theme for a local 24-hour clock. Usiku wraps around midnight
 * (20:00–04:59), Sahabu is dawn, Mochana the day, Jioni the dusk.
 */
export function themeForHour(hour: number): ThemeName {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const ordered: ThemeName[] = ['sahabu', 'mochana', 'jioni', 'usiku'];
  for (const name of ordered) {
    const [start, end] = tokens.themes[name].hours;
    const inWindow = start < end ? h >= start && h < end : h >= start || h < end;
    if (inWindow) return name;
  }
  // Themes must tile the day; a gap here is a token bug, surfaced by tests.
  throw new Error(`No theme covers hour ${h}`);
}
