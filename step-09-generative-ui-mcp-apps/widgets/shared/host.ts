import { App } from '@modelcontextprotocol/ext-apps';
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { parseResult } from './contracts.ts';
import type { WidgetData, WidgetKind } from './contracts.ts';

export function applyContext(context: McpUiHostContext) {
  const root = document.documentElement;
  if (context.theme) root.dataset.theme = context.theme;
  if (context.locale) root.lang = context.locale;
  // Only safe numeric insets and the standard theme are applied. No host CSS
  // URLs or fonts are injected into this network-free widget.
  if (context.safeAreaInsets) for (const [side, value] of Object.entries(context.safeAreaInsets)) {
    if (Number.isFinite(value)) root.style.setProperty(`--safe-${side}`, `${Math.max(0, Math.min(200, value))}px`);
  }
}
export type HostEvents = {
  data: (value: WidgetData) => void;
  status: (value: string) => void;
  error: (value: string) => void;
};
export function connectHost(kind: WidgetKind, events: HostEvents, app = new App(
  { name: `Stockroom ${kind}`, version: '0.9.0' }, {}, { autoResize: true, strict: true, webMcpBridge: false },
)) {
  let active = true;
  let connected = false;
  const receive = (result: unknown) => {
    if (!active) return;
    try { events.data(parseResult(result, kind)); events.status('Result received.'); }
    catch { events.error('Invalid or oversized result. Ask for a smaller, valid result in the conversation.'); }
  };
  app.ontoolresult = receive;
  app.ontoolinput = () => { if (active) events.status('Loading result…'); };
  app.ontoolcancelled = () => { if (active) events.error('Request cancelled. Retry in the conversation.'); };
  app.onhostcontextchanged = context => { if (active) applyContext(context); };
  app.onteardown = async () => { active = false; connected = false; return {}; };
  app.onerror = () => { if (active) events.error('Host connection error. Retry in the conversation.'); };
  app.onclose = () => { connected = false; if (active) events.status('Host disconnected.'); };
  const ready = app.connect(undefined, { timeout: 5000 }).then(() => {
    if (!active) { void app.close(); return; }
    connected = true;
    applyContext(app.getHostContext() ?? {});
    events.status('Connected. Waiting for tool result.');
  }).catch(() => { if (active) events.error('Host unavailable. Use the text result in the conversation.'); });
  return {
    ready,
    // Allowlisted, read-only callbacks for later wiring. No identity fields,
    // credentials, arbitrary tool names, or writes can cross this boundary.
    async refresh() {
      if (!active || !connected || !app.getHostCapabilities()?.serverTools) throw Error('Host tool calls are unavailable.');
      if (kind === 'order-form') throw Error('Refresh is not enabled for this form; use its search controls.');
      const call = kind === 'orders'
        ? { name: 'list_orders', arguments: { limit: 50 } }
        : { name: 'get_sales_summary', arguments: { groupBy: 'month' } };
      const result = await app.callServerTool(call, { timeout: 10_000 });
      receive(result);
    },
    async call(name: 'lookup_customers' | 'lookup_products' | 'create_order', args: Record<string, unknown>) {
      if (!active || !connected || !app.getHostCapabilities()?.serverTools) throw Error('Host tool calls are unavailable.');
      if (kind !== 'order-form') throw Error('This view cannot submit orders.');
      const result = await app.callServerTool({ name, arguments: args }, { timeout: 15_000 });
      if (!active) throw Error('View closed.');
      return result;
    },
    close() { active = false; connected = false; void app.close(); },
  };
}
