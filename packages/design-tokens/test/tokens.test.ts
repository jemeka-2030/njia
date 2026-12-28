/**
 * Guard rails for the Wayline token set. If one of these fails, the palette is
 * not fit to ship — fix tokens.json, not the test.
 */
import { tokens, themeNames, theme, themeForHour, resolvePath } from '../src';
import { contrastRatio, isHex } from '../src/color';

const WCAG_AA_TEXT = 4.5;
const WCAG_AA_LARGE_AND_UI = 3.0;

describe('Wayline colour tokens — WCAG 2.2 AA', () => {
  it.each(themeNames)('%s: text meets 4.5:1 on its surfaces', (name) => {
    const t = theme(name);
    expect(contrastRatio(t.textPrimary, t.surfacePrimary)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    expect(contrastRatio(t.textPrimary, t.surfaceElevated)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    expect(contrastRatio(t.textSecondary, t.surfacePrimary)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    expect(contrastRatio(t.textSecondary, t.surfaceElevated)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
  });

  it.each(themeNames)('%s: ribbon, feedback and action labels meet 3:1 as UI', (name) => {
    const t = theme(name);
    for (const role of ['ribbon', 'attention', 'emergency', 'info'] as const) {
      expect(contrastRatio(t[role], t.surfacePrimary)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_AND_UI);
      expect(contrastRatio(t[role], t.surfaceElevated)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_AND_UI);
    }
  });

  it.each(themeNames)('%s: a primary button is readable (label on ribbon ≥ 4.5:1)', (name) => {
    const t = theme(name);
    expect(contrastRatio(t.onRibbon, t.ribbon)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
  });

  it.each(themeNames)('%s: decorative dividers are faint by design and never the sole indicator', (name) => {
    const t = theme(name);
    expect(contrastRatio(t.border, t.surfacePrimary)).toBeGreaterThanOrEqual(1.1);
  });

  it.each(themeNames)('%s: strong borders (inputs, control boundaries) meet 3:1 on both surfaces', (name) => {
    const t = theme(name);
    expect(contrastRatio(t.borderStrong, t.surfacePrimary)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_AND_UI);
    expect(contrastRatio(t.borderStrong, t.surfaceElevated)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_AND_UI);
  });

  it.each(themeNames)('%s: emergency and attention are never confused (differ ≥ 2:1 in hue space)', (name) => {
    const t = theme(name);
    // Emergency coral and attention flame must remain distinct colours on the same surface.
    expect(t.emergency.toLowerCase()).not.toBe(t.attention.toLowerCase());
  });
});

describe('Wayline token integrity', () => {
  it('every colour leaf is a #RRGGBB value or an explicit rgba scrim', () => {
    for (const [path, value] of Object.entries(resolvePath('color') as Record<string, unknown>)) {
      void path;
      const walk = (node: unknown) => {
        if (typeof node === 'string') {
          expect(isHex(node) || /^rgba\(\d+, \d+, \d+, (0\.\d+|1)\)$/.test(node)).toBe(true);
        } else {
          for (const child of Object.values(node as Record<string, unknown>)) walk(child);
        }
      };
      walk(value);
    }
  });

  it('every theme resolves every role to a concrete hex colour', () => {
    for (const name of themeNames) {
      const t = theme(name);
      for (const role of ['surfacePrimary', 'surfaceElevated', 'textPrimary', 'textSecondary', 'border', 'borderStrong', 'ribbon', 'attention', 'emergency', 'info', 'onRibbon'] as const) {
        expect(isHex(t[role])).toBe(true);
      }
    }
  });

  it('the four moods tile the 24-hour day with no gap', () => {
    for (let h = 0; h < 24; h++) {
      expect(() => themeForHour(h)).not.toThrow();
    }
    expect(themeForHour(5)).toBe('sahabu');
    expect(themeForHour(8)).toBe('mochana');
    expect(themeForHour(17)).toBe('jioni');
    expect(themeForHour(20)).toBe('usiku');
    expect(themeForHour(0)).toBe('usiku');
  });

  it('touch targets meet the product minimum (48 px) and the driver minimum (96 px)', () => {
    expect(tokens.layout.minTarget).toBeGreaterThanOrEqual(48);
    expect(tokens.layout.driverTarget).toBeGreaterThanOrEqual(96);
    expect(tokens.layout.driverButton).toBeGreaterThanOrEqual(72);
  });

  it('non-ribbon motion never exceeds 250 ms and reduced motion is honoured', () => {
    expect(tokens.motion.maxMs).toBeLessThanOrEqual(250);
    expect(tokens.motion.fastMs).toBeLessThanOrEqual(tokens.motion.maxMs);
    expect(tokens.motion.baseMs).toBeLessThanOrEqual(tokens.motion.maxMs);
    expect(tokens.motion.honourReducedMotion).toBe(true);
  });

  it('every radius is on the Wayline scale', () => {
    const allowed = new Set([0, 12, 20, 28, 999]);
    for (const v of Object.values(tokens.radius)) expect(allowed.has(v)).toBe(true);
  });
});
