import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toCss, toDart } from '../src/generators';
import { themeNames, tokens } from '../src';

describe('CSS generator', () => {
  const css = toCss();

  it('starts from :root and declares one block per theme', () => {
    expect(css).toMatch(/^\/\* Wayline design tokens/);
    expect(css).toMatch(/^:root \{$/m);
    for (const name of themeNames) expect(css).toContain(`[data-nj-theme="${name}"]`);
  });

  it('exposes every semantic variable in every theme block', () => {
    const vars = ['--nj-surface-primary', '--nj-text-primary', '--nj-ribbon-default', '--nj-feedback-emergency', '--nj-on-ribbon'];
    for (const name of themeNames) {
      const block = css.split(`[data-nj-theme="${name}"] {`)[1].split('}')[0];
      for (const v of vars) expect(block).toContain(`${v}: #`);
    }
  });

  it('never carries theme or meta internals into CSS', () => {
    expect(css).not.toContain('--nj-themes');
    expect(css).not.toContain('--nj-meta');
  });

  it('publishes typography, space, radius and motion as variables', () => {
    expect(css).toContain('--nj-typography-family-display: Bricolage Grotesque;');
    expect(css).toContain(`--nj-radius-sheet: ${tokens.radius.sheet};`);
    expect(css).toContain(`--nj-motion-ribbon-draw-ms: ${tokens.motion.ribbonDrawMs};`);
  });

  it('writes the same file the build produces', () => {
    const onDisk = readFileSync(join(__dirname, '..', 'dist', 'css', 'wayline.css'), 'utf8');
    expect(onDisk).toBe(css);
  });
});

describe('Dart generator', () => {
  const dart = toDart();

  it('declares the Wayline class with colours and sizes', () => {
    expect(dart).toContain("import 'dart:ui' show Color;");
    expect(dart).toContain('abstract final class Wayline {');
    expect(dart).toContain('static const colorSurfacePaper = Color(0xFFF5F0E6);');
    expect(dart).toContain(`static const radiusSheet = ${tokens.radius.sheet};`);
  });

  it('names theme colours predictably', () => {
    expect(dart).toContain('static const themeUsikuRibbon = ');
    expect(dart).toContain('static const themeMochanaTextPrimary = ');
    expect(dart).toContain("static const themeUsikuName = 'usiku';");
  });

  it('is balanced and ends the class', () => {
    const opens = (dart.match(/\{/g) ?? []).length;
    const closes = (dart.match(/\}/g) ?? []).length;
    expect(opens).toBe(closes);
    expect(dart.trimEnd().endsWith('}')).toBe(true);
  });

  it('emits valid Dart identifiers only', () => {
    const names = [...dart.matchAll(/static const (\w+) =/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(30);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z][A-Za-z0-9]*$/);
  });

  it('matches the file the build produces', () => {
    const onDisk = readFileSync(join(__dirname, '..', 'dist', 'dart', 'wayline_tokens.dart'), 'utf8');
    expect(onDisk).toBe(dart);
  });
});
