import { describe, expect, it } from 'vitest';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { registerWidgetResources, resourceUi, widgetUris } from '../widgets/resources.ts';
import { readFileSync } from 'node:fs';

// The same registration helper used by the Worker, exercised through real SDK v2
// resources/list and resources/read requests. No auth database or Worker bindings.
const uris = widgetUris;
async function rpc(method: string, params: Record<string, unknown> = {}) {
  const server = new McpServer({ name: 'resource-test', version: '1.0.0' });
  registerWidgetResources(server, uris);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(new Request('https://example.test/mcp', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: {
        'io.modelcontextprotocol/protocol-version': '2026-07-28',
        'io.modelcontextprotocol/client-info': { name: 'resource-test', version: '1.0.0' },
      } } }),
    }));
    expect(response.status).toBe(200);
    return await response.json() as { result?: { resources?: { uri: string; mimeType: string; _meta: unknown }[]; contents?: { uri: string; mimeType: string; text: string; _meta: unknown }[] }; error?: unknown };
  } finally { await server.close(); }
}
describe('MCP Apps resources on the SDK v2 wire', () => {
  it('lists all three with standard MIME and security metadata', async () => {
    const response = await rpc('resources/list');
    expect(response.error).toBeUndefined();
    expect(response.result?.resources?.map(resource => resource.uri)).toEqual(uris);
    for (const resource of response.result?.resources ?? []) {
      expect(resource.mimeType).toBe(RESOURCE_MIME_TYPE);
      expect(resource._meta).toEqual({ ui: resourceUi });
    }
  });
  for (const [index, uri] of uris.entries()) it(`reads non-empty self-contained HTML: ${uri}`, async () => {
    const response = await rpc('resources/read', { uri });
    expect(response.error).toBeUndefined();
    const resource = response.result?.contents?.[0];
    expect(resource?.uri).toBe(uri);
    expect(resource?.mimeType).toBe('text/html;profile=mcp-app');
    expect(resource?._meta).toEqual({ ui: resourceUi });
    const html = resource?.text ?? '';
    expect(html.length).toBeGreaterThan(100_000);
    expect(html).toBe(readFileSync(`widgets/generated/${['OrdersTable', 'SalesChart', 'OrderForm'][index]}/index.html`, 'utf8'));
    const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, match => match.slice(0, match.indexOf('>') + 1) + '</script>');
    expect(markup).not.toMatch(/<[^>]+\b(?:src|href|srcset)\s*=\s*["'](?!#)/i);
    expect(markup).not.toMatch(/@import\b|url\(\s*["']?\s*(?:https?:|\/\/)/i);
    expect(html).toContain('<style');
    expect(html).toContain('<script');
  });
  it('refuses an unregistered URI', async () => {
    expect((await rpc('resources/read', { uri: 'ui://foreign/widget.html' })).error).toBeDefined();
  });
});
