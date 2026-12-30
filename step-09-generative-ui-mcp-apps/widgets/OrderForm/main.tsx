import { useRef, useState } from 'react';
import { z } from 'zod';
import { Shell, mount, useHost } from '../shared/ui.tsx';
import { checkPayloadSize } from '../shared/contracts.ts';
import { estimate } from '../shared/money.ts';

const pageSchema = z.object({ rows: z.array(z.object({ id: z.string().max(200), name: z.string().max(200), price: z.string().regex(/^\d{1,14}\.\d{2}$/).optional() })).max(25), nextCursor: z.string().nullable(), summary: z.string() });
type Page = z.infer<typeof pageSchema>;
type Submission = { customerName: string; items: { productName: string; quantity: number }[]; idempotencyKey: string };
function Form() {
  const host = useHost();
  const [customers, setCustomers] = useState<Page>({ rows: [], nextCursor: null, summary: '' });
  const [products, setProducts] = useState<Page>({ rows: [], nextCursor: null, summary: '' });
  const [customerQuery, setCustomerQuery] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [customer, setCustomer] = useState('');
  const [product, setProduct] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Search for a customer and product to begin.');
  const [pending, setPending] = useState<Submission | null>(null);
  const [done, setDone] = useState(false);
  const lock = useRef(false);
  const selected = products.rows.find(row => row.id === product);
  const selectedCustomer = customers.rows.find(row => row.id === customer);
  async function search(kind: 'customers' | 'products', next = false) {
    if (!host || lock.current) return;
    lock.current = true; setBusy(true);
    try {
      const page = kind === 'customers' ? customers : products;
      const result = await host.call(kind === 'customers' ? 'lookup_customers' : 'lookup_products', {
        search: kind === 'customers' ? customerQuery : productQuery, limit: 20,
        ...(next && page.nextCursor ? { cursor: page.nextCursor } : {}),
      });
      checkPayloadSize(result);
      if (result.isError) throw Error('Search failed. Retry or use the conversation.');
      const parsed = pageSchema.parse(result.structuredContent);
      if (kind === 'customers') { setCustomers(parsed); setCustomer(''); }
      else { setProducts(parsed); setProduct(''); }
      setMessage(parsed.summary);
    } catch { setMessage('Search failed or returned invalid data. Retry in the conversation.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function submit() {
    if (!host || lock.current || done) return;
    if (!pending && (!selected || !selectedCustomer || !confirmed || !Number.isInteger(quantity) || quantity < 1 || quantity > 10_000)) { setMessage('Select a customer and product, enter quantity and confirm.'); return; }
    // Freeze the entire payload after the first attempt. Even a timeout keeps
    // the same key and arguments; editing cannot accidentally create a retry.
    const args = pending ?? { customerName: selectedCustomer!.name, items: [{ productName: selected!.name, quantity }], idempotencyKey: crypto.randomUUID() };
    setPending(args); lock.current = true; setBusy(true);
    try {
      const result = await host.call('create_order', args);
      checkPayloadSize(result);
      if (result.isError) {
        const error = z.object({ summary: z.string().max(1000).optional() }).parse(result.structuredContent);
        setMessage(error.summary ?? 'Order failed. Retry the same submission or ask in the conversation.');
        return;
      }
      const receipt = z.object({ orderRef: z.string().min(1), orderId: z.string().min(1), total: z.string().regex(/^\d+\.\d{2}$/), summary: z.string().max(1000) }).parse(result.structuredContent);
      setMessage(receipt.summary); setDone(true);
    } catch { setMessage('Outcome unknown. Retry this same submission to retrieve its receipt without creating a duplicate.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form onSubmit={event => { event.preventDefault(); void submit(); }}>
    <fieldset disabled={busy || !!pending || done}><legend>Order details</legend>
      <label htmlFor="customer-search">Customer search</label><input id="customer-search" maxLength={100} value={customerQuery} onChange={e => { setCustomerQuery(e.target.value); setCustomers({ rows: [], nextCursor: null, summary: '' }); setCustomer(''); }} />
      <button type="button" onClick={() => void search('customers')}>Search customers</button><button type="button" disabled={!customers.nextCursor} onClick={() => void search('customers', true)}>Next customers</button>
      <label htmlFor="customer">Customer</label><select id="customer" required value={customer} onChange={e => setCustomer(e.target.value)}><option value="">Select a customer</option>{customers.rows.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
      <label htmlFor="product-search">Product search</label><input id="product-search" maxLength={100} value={productQuery} onChange={e => { setProductQuery(e.target.value); setProducts({ rows: [], nextCursor: null, summary: '' }); setProduct(''); }} />
      <button type="button" onClick={() => void search('products')}>Search products</button><button type="button" disabled={!products.nextCursor} onClick={() => void search('products', true)}>Next products</button>
      <label htmlFor="product">Product</label><select id="product" required value={product} onChange={e => setProduct(e.target.value)}><option value="">Select a product</option>{products.rows.map(row => <option key={row.id} value={row.id}>{row.name} · USD {row.price}</option>)}</select>
      <label htmlFor="quantity">Quantity (1–10,000)</label><input id="quantity" type="number" min={1} max={10000} step={1} required value={quantity} onChange={e => setQuantity(Number(e.target.value))} />
      <p>Estimated total: USD {selected?.price && Number.isInteger(quantity) && quantity > 0 && quantity <= 10000 ? estimate(selected.price, quantity) : '—'}. The server uses current catalog prices.</p>
      <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> Create this order at current catalog prices (recorded as paid).</label>
    </fieldset>
    <button type="submit" disabled={busy || done || !host || (!pending && !confirmed)}>{busy ? 'Working…' : pending && !done ? 'Retry same submission' : 'Create order'}</button>
    {done && <button type="button" onClick={() => { setPending(null); setDone(false); setConfirmed(false); setMessage('Ready for a new order.'); }}>Start another order</button>}
    <p role="status" aria-live="polite">{message}</p>
  </form>;
}
mount(<Shell kind="order-form" title="Create an order">{() => <Form />}</Shell>);
