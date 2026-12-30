import type { WidgetData, WidgetKind } from './contracts.ts';
// Invented demo records only. These are not exports from any tenant or database.
export const fixtures: Record<WidgetKind, WidgetData> = {
  orders: { kind: 'orders', rows: [
    { id: 'DEMO-101', customer: 'Example Corner Shop', date: '2026-01-12', total: '120.00' },
    { id: 'DEMO-102', customer: 'Example Market', date: '2026-01-13', total: '245.50' },
  ] },
  sales: { kind: 'sales', rows: [ { label: 'January', total: '365.50' }, { label: 'February', total: '420.00' }, { label: 'March', total: '298.00' } ] },
  'order-form': { kind: 'order-form', products: [ { id: 'DEMO-P1', name: 'Example carton', price: '12.00' }, { id: 'DEMO-P2', name: 'Example crate', price: '25.00' } ] },
};
