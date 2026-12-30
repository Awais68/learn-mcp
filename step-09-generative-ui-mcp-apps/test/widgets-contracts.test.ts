import { describe, expect, it } from 'vitest';
import { fallbackResult, MAX_ROWS, parseResult } from '../widgets/shared/contracts.ts';
import { fixtures } from '../widgets/shared/fixtures.ts';

describe('bounded results and useful text fallback', () => {
  for (const kind of ['orders', 'sales', 'order-form'] as const) {
    it(`preserves structured ${kind} and useful text without Apps metadata`, () => {
      const result = fallbackResult(fixtures[kind]);
      expect(result.content[0]?.text).toContain('USD');
      expect(result).not.toHaveProperty('_meta');
      expect(parseResult(result, kind)).toEqual(fixtures[kind]);
    });
  }
  it('describes an empty result', () => {
    expect(fallbackResult({ kind: 'orders', rows: [] }).content[0]?.text).toContain('No results');
  });
  it('rejects wrong shapes, identities, wrong kind, errors and oversized results', () => {
    for (const value of [null, {}, { structuredContent: { ...fixtures.orders, orgId: 'not-allowed' } }, { structuredContent: fixtures.sales }, { isError: true, structuredContent: fixtures.orders }, { structuredContent: fixtures.orders, content: 'x'.repeat(32769) }]) {
      expect(() => parseResult(value, 'orders')).toThrow();
    }
  });
  it('enforces row limits and exact decimals', () => {
    const row = { id: 'DEMO', customer: 'Example', date: '2026-01-01', total: '1.00' };
    expect(() => fallbackResult({ kind: 'orders', rows: Array.from({ length: MAX_ROWS + 1 }, () => row) })).toThrow();
    expect(() => fallbackResult({ kind: 'orders', rows: [{ ...row, total: 'NaN' }] })).toThrow();
    expect(() => fallbackResult({ kind: 'orders', rows: [{ ...row, date: '2026-02-30' }] })).toThrow();
  });
  it('counts multibyte text and bounds the combined text/structured envelope', () => {
    expect(() => parseResult({ structuredContent: fixtures.orders, content: '€'.repeat(12000) }, 'orders')).toThrow();
    const row = { id: 'a'.repeat(120), customer: '€'.repeat(120), date: '2026-01-01', total: '1.00' };
    expect(() => fallbackResult({ kind: 'orders', rows: Array.from({ length: 50 }, () => row) })).toThrow();
  });
});
