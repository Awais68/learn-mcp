import { z } from 'zod';
import type { RequestDatabase } from './client.ts';
export const lookupInput = z.strictObject({
  search: z.string().trim().max(100).default(''),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(25).default(20),
});
export const lookupOutput = z.object({
  rows: z.array(z.object({ id: z.string().max(200), name: z.string().max(200), price: z.string().optional() })).max(25),
  nextCursor: z.string().nullable(), summary: z.string(),
});
export async function lookup(db: RequestDatabase, orgId: string, kind: 'customers' | 'products', input: z.infer<typeof lookupInput>) {
  const id = kind === 'customers' ? 'customer_id' : 'product_id';
  const price = kind === 'products' ? ', list_price::numeric(14,2)::text AS price' : '';
  const result = await db.query(`SELECT ${id} AS id, name${price} FROM ${kind}
    WHERE org_id = $1 AND strpos(lower(name), lower($2)) > 0 AND ($3::text IS NULL OR ${id} > $3)
    ORDER BY ${id} LIMIT $4`, [orgId, input.search, input.cursor ?? null, input.limit + 1]);
  const more = result.rows.length > input.limit;
  const rows = result.rows.slice(0, input.limit).map(row => ({ id: String(row.id), name: String(row.name), ...(kind === 'products' ? { price: String(row.price) } : {}) }));
  return lookupOutput.parse({ rows, nextCursor: more ? rows.at(-1)!.id : null, summary: rows.length ? `${rows.length} ${kind}${more ? ' (more available)' : ''}.` : `No matching ${kind}.` });
}
