import { useState } from 'react';
import { Shell, Empty, mount } from '../shared/ui.tsx';
import type { WidgetData } from '../shared/contracts.ts';
export function Orders({ data }: { data: WidgetData }) {
  const [filter, setFilter] = useState('');
  if (data.kind !== 'orders') return <Empty />;
  const rows = data.rows.filter(row => `${row.id} ${row.customer}`.toLowerCase().includes(filter.toLowerCase()));
  return <><label htmlFor="filter">Filter this page</label><input id="filter" type="search" maxLength={120} value={filter} onChange={event => setFilter(event.target.value)} />
    {rows.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Orders table"><table><caption>{rows.length} orders · USD</caption><thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Date</th><th scope="col" className="number">Total</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.id}</th><td>{row.customer}</td><td>{row.date}</td><td className="number">{row.total}</td></tr>)}</tbody></table></div> : <Empty />}{data.nextCursor && <p>More orders are available. Ask for the next page in the conversation.</p>}</>;
}
mount(<Shell kind="orders" title="Orders">{data => <Orders data={data} />}</Shell>);
