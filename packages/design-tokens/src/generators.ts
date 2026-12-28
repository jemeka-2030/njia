/**
 * Format generators: CSS custom properties and a Dart constants file.
 * Both are produced from the same token tree so web and Flutter never drift.
 * Everything here is a pure function of tokens.json — no values are hard-coded.
 */
import { tokens, themeNames, theme, flattenTokens } from './index';

/** Theme properties that are colours. */
type RoleKey = Exclude<keyof ReturnType<typeof theme>, 'name' | 'label' | 'hours'>;

/** "color-surface-paper", "typography-size-2xl". */
function cssVarName(group: string, ...parts: string[]): string {
  return `--nj-${[group, ...parts].map((p) => p.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()).join('-')}`;
}

/** "colorSurfacePaper", "typographySize2xl", "motionEasingStandard". */
function dartName(path: string): string {
  const [head, ...tail] = path.split('.');
  return head + tail.map((p) => p.replace(/[^A-Za-z0-9]/g, '')).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

const isHex = (v: unknown): boolean => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

const dartColor = (hex: string) => `Color(0xFF${hex.slice(1).toUpperCase()})`;

/** Token groups that measure length in logical pixels. */
const LENGTH_GROUPS = ['space', 'radius', 'layout'];

/** Text sizes and line heights are lengths too, whatever group they live in. */
const isLength = (path: string): boolean => {
  const [group, subgroup] = path.split('.');
  return LENGTH_GROUPS.includes(group) || subgroup === 'size' || subgroup === 'lineHeight' || path === 'typography.driverMinBody';
};

/**
 * A number with the Dart type it is declared with. Lengths become `double`
 * because every sizing API in Flutter takes one; integral counts (font
 * weights, durations) stay `int`.
 */
function dartNumber(path: string, value: number): { type: 'int' | 'double'; literal: string } {
  if (!Number.isFinite(value)) throw new Error(`token ${path} is not a finite number`);
  if (isLength(path) || !Number.isInteger(value)) return { type: 'double', literal: Number.isInteger(value) ? `${value}.0` : String(value) };
  return { type: 'int', literal: String(value) };
}

function dartLiteral(value: string): string {
  return isHex(value) ? dartColor(value) : `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Semantic roles every theme must provide; the key is the resolved-theme property. */
const roles: ReadonlyArray<readonly [group: string, leaf: string, key: RoleKey, suffix: string]> = [
  ['surface', 'primary', 'surfacePrimary', 'SurfacePrimary'],
  ['surface', 'elevated', 'surfaceElevated', 'SurfaceElevated'],
  ['text', 'primary', 'textPrimary', 'TextPrimary'],
  ['text', 'secondary', 'textSecondary', 'TextSecondary'],
  ['border', 'default', 'border', 'Border'],
  ['border', 'strong', 'borderStrong', 'BorderStrong'],
  ['ribbon', 'default', 'ribbon', 'Ribbon'],
  ['feedback', 'attention', 'attention', 'Attention'],
  ['feedback', 'emergency', 'emergency', 'Emergency'],
  ['feedback', 'info', 'info', 'Info'],
  ['on', 'ribbon', 'onRibbon', 'OnRibbon'],
];

/** CSS custom properties for every leaf plus a `[data-nj-theme]` block per theme. */
export function toCss(): string {
  const lines: string[] = [
    '/* Wayline design tokens — GENERATED FILE, do not edit. Source: packages/design-tokens/tokens.json */',
    ':root {',
  ];
  for (const [path, value] of Object.entries(flattenTokens(tokens))) {
    if (path.startsWith('themes.') || path.startsWith('meta.') || typeof value === 'boolean') continue;
    const [group, ...rest] = path.split('.');
    lines.push(`  ${cssVarName(group, ...rest)}: ${value};`);
  }
  for (const name of themeNames) {
    const t = theme(name);
    lines.push('}', '', `[data-nj-theme="${name}"] {`);
    for (const [group, leaf, key] of roles) lines.push(`  ${cssVarName(group, leaf)}: ${t[key]};`);
  }
  lines.push('}', '');
  return lines.join('\n');
}

/** Dart constants: colours as 0xFFRRGGBB values, lengths as doubles, counts as ints, strings as consts. */
export function toDart(): string {
  const lines: string[] = [
    '// Wayline design tokens — GENERATED FILE, do not edit.',
    '// Source: packages/design-tokens/tokens.json',
    '//',
    '// Kept out of dart format: this file must equal the generator output byte for byte.',
    '// dart format off',
    '',
    "import 'dart:ui' show Color;",
    '',
    '/// Colours, sizes, durations and theme palettes for every Njia Flutter surface.',
    'abstract final class Wayline {',
  ];
  for (const [path, value] of Object.entries(flattenTokens(tokens))) {
    if (path.startsWith('themes.') || path.startsWith('meta.')) continue;
    if (typeof value === 'string') lines.push(`  static const ${dartName(path)} = ${dartLiteral(value)};`);
    if (typeof value === 'number') {
      const { type, literal } = dartNumber(path, value);
      lines.push(`  static const ${type} ${dartName(path)} = ${literal};`);
    }
  }
  for (const name of themeNames) {
    const t = theme(name);
    const pascal = name.charAt(0).toUpperCase() + name.slice(1);
    for (const [, , key, suffix] of roles) lines.push(`  static const theme${pascal}${suffix} = ${dartColor(t[key])};`);
    lines.push(`  static const theme${pascal}Name = '${name}';`);
    lines.push(`  static const theme${pascal}Label = ${dartLiteral(t.label)};`);
  }
  lines.push('}', '');
  return lines.join('\n');
}
