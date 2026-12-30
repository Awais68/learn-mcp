import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@modelcontextprotocol/ext-apps';
import { connectHost, applyContext } from '../widgets/shared/host.ts';
import { fallbackResult } from '../widgets/shared/contracts.ts';
import { fixtures } from '../widgets/shared/fixtures.ts';

const root = { dataset: {} as Record<string, string>, lang: '', style: { setProperty: vi.fn() } };
beforeEach(() => { root.dataset = {}; vi.stubGlobal('document', { documentElement: root }); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup() {
  const app = new App({ name: 'host-test', version: '1' }, {}, { autoResize: true });
  const events = { data: vi.fn(), error: vi.fn(), status: vi.fn() };
  vi.spyOn(app, 'connect').mockImplementation(async () => {
    expect(app.ontoolresult).toBeTypeOf('function');
    expect(app.onhostcontextchanged).toBeTypeOf('function');
    expect(app.onteardown).toBeTypeOf('function');
  });
  vi.spyOn(app, 'getHostContext').mockReturnValue({ theme: 'dark', locale: 'en' });
  vi.spyOn(app, 'getHostCapabilities').mockReturnValue({ serverTools: {} });
  vi.spyOn(app, 'close').mockResolvedValue();
  return { app, events };
}
describe('shared host lifecycle and callback boundary', () => {
  it('registers handlers before connecting; receives valid results and loading/cancellation', async () => {
    const { app, events } = setup();
    const host = connectHost('orders', events, app); await host.ready;
    expect(root.dataset.theme).toBe('dark');
    app.ontoolinput?.({ arguments: {} });
    expect(events.status).toHaveBeenCalledWith('Loading result…');
    app.ontoolresult?.(fallbackResult(fixtures.orders));
    expect(events.data).toHaveBeenCalledWith(fixtures.orders);
    app.ontoolcancelled?.({});
    expect(events.error).toHaveBeenCalledWith(expect.stringContaining('cancelled'));
    host.close(); expect(app.close).toHaveBeenCalled();
  });
  it('rejects malformed data without updating the displayed result', async () => {
    const { app, events } = setup(); const host = connectHost('orders', events, app); await host.ready;
    app.ontoolresult?.({ content: [], structuredContent: { kind: 'orders', rows: 'bad' } });
    expect(events.data).not.toHaveBeenCalled(); expect(events.error).toHaveBeenCalled(); host.close();
  });
  it('uses only the host for allowlisted, identity-free callbacks', async () => {
    const { app, events } = setup();
    const call = vi.spyOn(app, 'callServerTool').mockResolvedValue(fallbackResult(fixtures.orders));
    const host = connectHost('orders', events, app); await host.ready; await host.refresh();
    expect(call).toHaveBeenCalledWith({ name: 'list_orders', arguments: { limit: 50 } }, { timeout: 10000 });
    expect(events.data).toHaveBeenCalledWith(fixtures.orders); host.close();
  });
  it('uses the existing summary argument spelling', async () => {
    const { app, events } = setup(); const call = vi.spyOn(app, 'callServerTool').mockResolvedValue(fallbackResult(fixtures.sales));
    const host = connectHost('sales', events, app); await host.ready; await host.refresh();
    expect(call).toHaveBeenCalledWith({ name: 'get_sales_summary', arguments: { groupBy: 'month' } }, { timeout: 10000 }); host.close();
  });
  it('refuses callbacks without host capability and never submits orders', async () => {
    const { app, events } = setup(); const call = vi.spyOn(app, 'callServerTool');
    const host = connectHost('order-form', events, app); await host.ready;
    await expect(host.refresh()).rejects.toThrow('not enabled'); expect(call).not.toHaveBeenCalled(); host.close();
    vi.spyOn(app, 'getHostCapabilities').mockReturnValue({});
    const other = connectHost('orders', events, app); await other.ready;
    await expect(other.refresh()).rejects.toThrow('unavailable'); expect(call).not.toHaveBeenCalled(); other.close();
  });
  it('handles connection rejection and ignores late notifications after cleanup', async () => {
    const { app, events } = setup(); vi.spyOn(app, 'connect').mockRejectedValue(Error('offline'));
    const host = connectHost('orders', events, app); await host.ready;
    expect(events.error).toHaveBeenCalledWith(expect.stringContaining('unavailable'));
    host.close(); app.ontoolresult?.(fallbackResult(fixtures.orders)); expect(events.data).not.toHaveBeenCalled();
  });
  it('applies live theme changes and clamps safe areas without loading host fonts', () => {
    applyContext({ theme: 'light', safeAreaInsets: { top: -10, right: 300, bottom: 4, left: 0 } });
    expect(root.dataset.theme).toBe('light');
    expect(root.style.setProperty).toHaveBeenCalledWith('--safe-top', '0px');
    expect(root.style.setProperty).toHaveBeenCalledWith('--safe-right', '200px');
  });
});
