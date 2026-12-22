import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const transform = require('../scripts/loader-browser.cjs') as (source: string) => string;

it('keeps Node loading out of the Next browser bundle', () => {
  const bootRequire = createRequire(require.resolve('@react-cordis/boot'));
  const source = readFileSync(bootRequire.resolve('@deepseek-ai/cordis-plugin-loader'), 'utf8');
  const transformed = transform(source);
  expect(source).toContain('from "node:fs"');
  expect(transformed).not.toMatch(/from "node:(?:url|fs|path|timers)/);
  expect(transformed).not.toContain('process.platform');
  expect(transformed).not.toContain('new Function(');
  expect(transformed).toContain('this.ctx.loader.internal.import(name, parent, {})');
});
