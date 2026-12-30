import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { registerSalesTools } from '../src/tools/sales.ts';
import { RequestDatabase } from '../src/db/client.ts';
import { createOrder, createOrderInput } from '../src/db/create-order.ts';
import { lookup, lookupInput } from '../src/db/lookups.ts';
import { assertTestDatabase } from '../scripts/test-database-guard.ts';
import { cents, estimate } from '../widgets/shared/money.ts';
import { parseResult } from '../widgets/shared/contracts.ts';
import { widgetUris } from '../widgets/resources.ts';
vi.mock('../widgets/shared/ui.tsx', async importOriginal => ({ ...await importOriginal<typeof import('../widgets/shared/ui.tsx')>(), mount: vi.fn() }));
import { Orders } from '../widgets/OrdersTable/main.tsx';
const input = { customerName: 'Customer', items: [{ productName: 'Product', quantity: 3 }], idempotencyKey: '00000000-0000-4000-8000-000000000001' };
const receipt = { orderRef: 'ORD-EXISTING', orderId: 'existing', customer: 'Customer', itemCount: 1, total: '0.30', summary: 'Existing order receipt' };
function database(rows: Record<string, unknown>[][]) {
  const db = new RequestDatabase('');
  const query = vi.spyOn(db, 'query').mockImplementation(async () => ({ rows: rows.shift() ?? [], rowCount: 0, command: '', oid: 0, fields: [] }));
  return { db, query };
}
async function rpc(role: string, name: string, args: Record<string, unknown> = {}, list = false) {
  const { db, query } = database([]);
  vi.spyOn(db, 'forTenant').mockImplementation(async (_org, fn) => fn(db));
  const server = new McpServer({ name: 'mvp-test', version: '1' });
  registerSalesTools(server, db, { userId: 'user-a', orgId: 'org-a', role, requestId: 'r', tier: 'shared', databaseBindingName: 'HYPERDRIVE' });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true }); await server.connect(transport);
  try {
    const response = await transport.handleRequest(new Request('https://example.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: list ? 'tools/list' : 'tools/call', params: { name, arguments: args, _meta: { 'io.modelcontextprotocol/protocol-version': '2026-07-28', 'io.modelcontextprotocol/client-info': { name: 'test', version: '1' } } } }) }));
    return { body: await response.json() as { result?: { isError?: boolean; content?: { text: string }[]; structuredContent?: Record<string, unknown>; tools?: { name: string; _meta?: { ui?: { resourceUri?: string } } }[] }; error?: unknown }, query };
  } finally { await server.close(); }
}
describe('local database test guard', () => {
  it('allows only an explicitly named local Step 09 test database', () => {
    expect(assertTestDatabase(undefined)).toBe(false);
    expect(assertTestDatabase('postgresql://u:p@localhost:5432/step-09-test')).toBe(true);
    for (const url of ['postgresql://u:p@localhost/step-09', 'postgresql://u:p@localhost/step-08-test', 'postgresql://u:p@localhost/anything_test', 'postgresql://u:p@remote.neon.tech/step-09-test', 'postgresql://u:p@localhost/step-09-test?host=remote', 'https://localhost/step-09-test', 'broken']) expect(() => assertTestDatabase(url)).toThrow();
    expect(() => assertTestDatabase('postgres://u:p@localhost/step-09-test', 'postgres://other:secret@localhost/step-09-test')).toThrow();
  });
});
describe('order writes, exact money and retries', () => {
  it('uses exact integer cents for UI estimates, including values above floating point precision', () => {
    expect(estimate('0.10', 3)).toBe('0.30');
    expect(estimate('99999999999999.99', 10000)).toBe('999999999999999900.00');
    expect(() => cents('0.1')).toThrow(); expect(() => estimate('1.00', 1.2)).toThrow();
  });
  it('returns the saved receipt without inserting again', async () => {
    const { db, query } = database([[], [{ matches: true, response: receipt }]]);
    expect(await createOrder(db, 'org-a', input, 'user-a')).toEqual(receipt);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1]?.[1]).toEqual(['org-a', 'user-a', input.idempotencyKey, JSON.stringify({ customerName: input.customerName, items: input.items })]);
  });
  it('refuses reusing a key for different arguments', async () => {
    const { db, query } = database([[], [{ matches: false, response: receipt }]]);
    await expect(createOrder(db, 'org-a', input, 'user-a')).rejects.toThrow('different arguments'); expect(query).toHaveBeenCalledTimes(2);
  });
  for (const customers of [[], [{ customer_id: 'a' }, { customer_id: 'b' }]]) it(`rejects ${customers.length ? 'ambiguous' : 'missing'} customers explicitly`, async () => {
    const { db } = database([[{ idempotency_key: input.idempotencyKey }], customers]);
    await expect(createOrder(db, 'org-a', input, 'user-a')).rejects.toThrow(customers.length ? 'ambiguous' : 'not found');
  });
  for (const products of [[], [{ name: 'Product' }, { name: 'Product' }]]) it(`rejects ${products.length ? 'ambiguous' : 'missing'} products explicitly`, async () => {
    const { db } = database([[{ idempotency_key: input.idempotencyKey }], [{ customer_id: 'c' }], products]);
    await expect(createOrder(db, 'org-a', input, 'user-a')).rejects.toThrow(products.length ? 'ambiguous' : 'not found');
  });
  it('sends prices as decimal strings and returns the SQL numeric total', async () => {
    const { db, query } = database([[{ idempotency_key: input.idempotencyKey }], [{ customer_id: 'c' }], [{ name: 'Product', product_id: 'p', list_price: '0.10' }], [], [], [{ total: '0.30' }], []]);
    const result = await createOrder(db, 'org-a', input, 'user-a');
    expect(result.total).toBe('0.30'); expect(result.orderRef).toMatch(/^ORD-\d{8}-[0-9A-F]{32}$/);
    expect(query.mock.calls[4]?.[1]?.[5]).toBe('0.10'); expect(query.mock.calls[5]?.[0]).toContain('SUM(quantity * unit_price)::numeric');
  });
  it('requires a retry key and refuses identity inputs', () => {
    expect(() => createOrderInput.parse({ ...input, orgId: 'other' })).toThrow();
    expect(() => createOrderInput.parse({ ...input, idempotencyKey: undefined })).toThrow();
    expect(() => lookupInput.parse({ userId: 'other' })).toThrow();
  });
});
describe('tools on SDK v2 wire', () => {
  it('links three tools using standard metadata', async () => {
    const { body } = await rpc('member', '', {}, true);
    for (const [i, name] of ['list_orders', 'get_sales_summary', 'open_order_form'].entries()) expect(body.result?.tools?.find(tool => tool.name === name)?._meta?.ui?.resourceUri).toBe(widgetUris[i]);
  });
  for (const [name, args] of [['list_orders', {}], ['get_sales_summary', { groupBy: 'month' }], ['open_order_form', {}], ['lookup_customers', {}], ['lookup_products', {}], ['create_order', input]] as const) it(`refuses unauthorized role for ${name} without accessing business DB`, async () => {
    const { body, query } = await rpc('revoked', name, args); expect(body.result?.isError).toBe(true); expect(query).not.toHaveBeenCalled();
  });
  it('offers a useful text fallback for an empty orders result and read-only form', async () => {
    const orders = await rpc('member', 'list_orders'); expect(orders.body.result?.content?.[0]?.text).toContain('No orders');
    const form = await rpc('member', 'open_order_form'); expect(form.body.result?.content?.[0]?.text).toContain('idempotencyKey'); expect(form.query).not.toHaveBeenCalled();
  });
  it('returns order resolution failures as explicit error results', async () => {
    const { body } = await rpc('member', 'create_order', input); expect(body.result?.isError).toBe(true); expect(body.result?.structuredContent).toHaveProperty('error');
  });
  it('bounds lookup SQL and scopes every query by the verified tenant', async () => {
    const { db, query } = database([[{ id: 'p1', name: 'One', price: '1.00' }, { id: 'p2', name: 'Two', price: '2.00' }]]);
    const page = await lookup(db, 'org-a', 'products', { search: '% hostile', limit: 1 });
    expect(page.rows).toHaveLength(1); expect(page.nextCursor).toBe('p1'); expect(query.mock.calls[0]?.[1]).toEqual(['org-a', '% hostile', null, 2]);
  });
});
it('renders hostile customer text escaped in the actual orders component', () => {
  const text = '<img src=x onerror=alert(1)>';
  const html = renderToStaticMarkup(createElement(Orders, { data: { kind: 'orders', rows: [{ id: 'one', customer: text, date: '2026-01-01', total: '1.00' }] } }));
  expect(html).toContain('&lt;img'); expect(html).not.toContain('<img');
});
it('preserves truncation and rejects invented weekly sales', () => {
  const structuredContent = { groupBy: 'month', period: { from: '2026-01-01', to: '2026-12-01' }, rows: [], rowCount: 0, truncated: true, summary: 'Partial' };
  expect(parseResult({ structuredContent }, 'sales')).toHaveProperty('truncated', true);
  expect(() => parseResult({ structuredContent: { ...structuredContent, groupBy: 'week' } }, 'sales')).toThrow();
});
