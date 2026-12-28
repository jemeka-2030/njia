/** Build step: emits dist/css/wayline.css and dist/dart/wayline_tokens.dart. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { toCss, toDart } from './generators';

const root = __dirname;
const files: Array<[string, string]> = [
  [join(root, 'css', 'wayline.css'), toCss()],
  [join(root, 'dart', 'wayline_tokens.dart'), toDart()],
];
for (const [file, content] of files) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`wrote ${file}`);
}
