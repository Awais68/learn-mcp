import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const sandbox = mkdtempSync(join(tmpdir(), 'stockroom-widget-guard-'));
const checker = resolve('scripts/check-widgets.mjs');
beforeAll(() => {
  for (const path of ['widgets', 'scripts', 'package.json', 'package-lock.json', 'vite.widgets.config.ts', 'tsconfig.widgets.json']) cpSync(path, join(sandbox, path), { recursive: true });
});
afterAll(() => rmSync(sandbox, { recursive: true, force: true }));
function probe() { return spawnSync(process.execPath, [checker], { cwd: sandbox, encoding: 'utf8' }); }
function restore() { cpSync('widgets', join(sandbox, 'widgets'), { recursive: true }); }
describe('Worker artifact guard (isolated copies, never touches real outputs)', () => {
  it('accepts the complete build', () => { expect(probe().status).toBe(0); });
  for (const [name, mutate, message] of [
    ['missing HTML', () => rmSync(join(sandbox, 'widgets/generated/OrdersTable/index.html')), 'ENOENT'],
    ['empty HTML', () => writeFileSync(join(sandbox, 'widgets/generated/OrdersTable/index.html'), ''), 'Empty'],
    ['stale source', () => appendFileSync(join(sandbox, 'widgets/shared/styles.css'), '\n/* changed */'), 'source hash mismatch'],
    ['oversized raw HTML', () => appendFileSync(join(sandbox, 'widgets/generated/OrdersTable/index.html'), ' '.repeat(500001)), 'budget'],
    ['tampered Worker module', () => appendFileSync(join(sandbox, 'widgets/generated/OrdersTable.ts'), '\n// tampered'), 'module mismatch'],
    ['external asset', () => appendFileSync(join(sandbox, 'widgets/generated/OrdersTable/index.html'), '<img src="https://example.test/image.png">'), 'External'],
    ['CSS import', () => appendFileSync(join(sandbox, 'widgets/generated/OrdersTable/index.html'), '<style>@import "https://example.test/style.css";</style>'), 'External'],
    ['missing manifest', () => rmSync(join(sandbox, 'widgets/generated/manifest.json')), 'ENOENT'],
  ] as const) it(`fails closed: ${name}`, () => {
    restore(); mutate(); const result = probe(); expect(result.status).not.toBe(0); expect(result.stderr).toContain(message); restore();
  });
  it('enforces gzip independently of raw size', () => {
    restore();
    // Deterministic poorly compressible text; below raw cap but above gzip cap.
    let state = 123456789;
    const noise = Array.from({ length: 220000 }, () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return String.fromCharCode(33 + ((state >>> 0) % 90)); }).join('');
    writeFileSync(join(sandbox, 'widgets/generated/OrdersTable/index.html'), `<html><style></style><script>${noise.replaceAll('</script>', '')}</script></html>`);
    const result = probe(); expect(result.status).not.toBe(0); expect(result.stderr).toContain('budget'); restore();
  });
});
