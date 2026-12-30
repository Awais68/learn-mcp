import { Shell, Empty, mount } from '../shared/ui.tsx';
import type { WidgetData } from '../shared/contracts.ts';
function Chart({ data }: { data: WidgetData }) {
  if (data.kind !== 'sales' || !data.rows.length) return <Empty />;
  const max = Math.max(1, ...data.rows.map(row => Number(row.total)));
  return <>{data.truncated && <p role="status">Partial results: more groups exist. This chart is not the full total. Narrow the date range or increase the limit.</p>}<svg viewBox={`0 0 600 ${data.rows.length * 40 + 20}`} role="img" aria-labelledby="chart-title chart-description"><title id="chart-title">Sales in USD</title><desc id="chart-description">Exact amounts are in the table below. Bar length shows sales relative to the largest value.</desc>{data.rows.map((row, i) => <g key={row.label}><text x="0" y={i * 40 + 25}>{row.label}</text><rect x="150" y={i * 40 + 8} width={Number(row.total) / max * 440} height="24" fill="currentColor" /></g>)}</svg>
  <table><caption>Sales values · USD</caption><thead><tr><th scope="col">Group</th><th scope="col" className="number">Sales</th></tr></thead><tbody>{data.rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td className="number">{row.total}</td></tr>)}</tbody></table></>;
}
mount(<Shell kind="sales" title="Sales overview">{data => <Chart data={data} />}</Shell>);
