import type { McpServer } from '@modelcontextprotocol/server';
import { registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { McpUiResourceMeta } from '@modelcontextprotocol/ext-apps';
import orders from './generated/OrdersTable.ts';
import sales from './generated/SalesChart.ts';
import form from './generated/OrderForm.ts';

export const resourceUi = {
  csp: { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] },
  permissions: {},
  prefersBorder: true,
  availableDisplayModes: ['inline'],
} satisfies McpUiResourceMeta;

export const widgetUris = ['ui://stockroom/orders-v1.html', 'ui://stockroom/sales-v1.html', 'ui://stockroom/order-form-v1.html'] as const;

export function registerWidgetResources(server: McpServer, uris: readonly [string, string, string] = widgetUris) {
  const names = ['OrdersTable', 'SalesChart', 'OrderForm'];
  const html = [orders, sales, form];
  uris.forEach((uri, index) => {
    const text = html[index];
    if (!text?.trim()) throw Error('Missing widget artifact');
    registerAppResource(server, names[index]!, uri, {
      mimeType: RESOURCE_MIME_TYPE,
      description: 'Stockroom interactive view. Static template; company data arrives only through authenticated tools.',
      _meta: { ui: resourceUi },
    }, async () => ({ contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text, _meta: { ui: resourceUi } }] }));
  });
}
