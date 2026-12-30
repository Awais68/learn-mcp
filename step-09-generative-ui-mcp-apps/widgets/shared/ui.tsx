import { Component, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { connectHost } from './host.ts';
import { createContext, useContext } from 'react';
export const HostContext = createContext<ReturnType<typeof connectHost> | null>(null);
export const useHost = () => useContext(HostContext);
import type { WidgetData, WidgetKind } from './contracts.ts';
import './styles.css';

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert">This view could not render. Use the text result in the conversation.</p> : this.props.children; }
}
export function Shell({ kind, title, children }: { kind: WidgetKind; title: string; children: (data: WidgetData) => ReactNode }) {
  const [data, setData] = useState<WidgetData | null>(null);
  const [status, setStatus] = useState('Connecting to host…');
  const [connection, setConnection] = useState<ReturnType<typeof connectHost> | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const host = connectHost(kind, { data: value => { setData(value); setError(''); }, status: setStatus, error: value => { setError(value); setStatus('Unable to load result.'); } });
    setConnection(host);
    return () => host.close();
  }, [kind]);
  return <main aria-labelledby="title">
    <header><p className="eyebrow">STOCKROOM</p><h1 id="title">{title}</h1></header>
    <p role="status" aria-live="polite">{status}</p>
    {error && <p role="alert" className="notice">{error}</p>}
    <section aria-busy={status.startsWith('Loading')}>{data ? <HostContext.Provider value={connection}>{children(data)}</HostContext.Provider> : <Empty>Waiting for company data…</Empty>}</section>
    <footer>Company data is supplied by authenticated server tools.</footer>
  </main>;
}
export function mount(node: ReactNode) {
  const root = document.getElementById('root');
  if (!root) throw Error('Widget root missing');
  createRoot(root).render(<ErrorBoundary>{node}</ErrorBoundary>);
}
export function Empty({ children = 'No results. Try different filters in the conversation.' }: { children?: ReactNode }) {
  return <p role="status" className="notice">{children}</p>;
}
