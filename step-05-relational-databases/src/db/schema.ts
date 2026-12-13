/**
 * `describe_schema`: the read-only map a model gets before writing a query.
 *
 * The tables are the product, not this file's implementation: the model sees
 * names, types, keys and relationships, and from that can choose an approved
 * question or explain why none fits.
 */
import { z } from "zod";

import type { RequestDatabase } from "./client.ts";

export const describeSchemaInput = z.object({
  includeStaging: z
    .boolean()
    .default(false)
    .describe(
      "Include the `staging` schema, where the bootcamp keeps the messy " +
        "flat import and its normalization steps. Leave false for the " +
        "business tables a rep should use.",
    ),
});

export const schemaColumnSchema = z.object({
  name: z.string(),
  type: z.string().describe("The Postgres data type, as Postgres spells it."),
  nullable: z.boolean(),
  primaryKey: z.boolean(),
});

export const schemaTableSchema = z.object({
  schema: z.string(),
  name: z.string(),
  columns: z.array(schemaColumnSchema),
});

export const schemaRelationshipSchema = z.object({
  from: z
    .string()
    .describe("The parent table, as schema.table, on the one side of the link."),
  to: z
    .string()
    .describe("The child table, as schema.table, on the many side of the link."),
  kind: z.enum(["one-to-many"]),
});

export const describeSchemaOutput = z.object({
  summary: z.string().describe("A short, plain-language overview."),
  tables: z.array(schemaTableSchema),
  relationships: z.array(schemaRelationshipSchema),
});

export type SchemaTable = z.infer<typeof schemaTableSchema>;
export type SchemaRelationship = z.infer<typeof schemaRelationshipSchema>;

type TableRow = { table_schema: string; table_name: string };
type ColumnRow = {
  table_schema: string;
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: "YES" | "NO";
};
type KeyRow = {
  schema: string;
  table_name: string;
  constraint_name: string;
  kind: string;
  columns: string[] | string;
};
type ForeignKeyRow = {
  constraint_name: string;
  schema: string;
  table_name: string;
  ref_schema: string;
  ref_table: string;
};

const SCHEMAS = ["public", "staging"] as const;

const tableKey = (schema: string, name: string) => `${schema}.${name}`;

/**
 * node-postgres normally parses a `text[]` into a JS array. In workerd it can
 * arrive as the Postgres literal (`{org_id,order_id}`), so accept both forms
 * rather than depending on one runtime's parser.
 */
function parseTextArray(value: string[] | string): string[] {
  if (Array.isArray(value)) return value;
  return value
    .replace(/^\{/, "")
    .replace(/\}$/, "")
    .split(",")
    .map((item) => item.replace(/^"|"$/g, "").trim())
    .filter((item) => item !== "");
}

/** Reads the live catalog, so the answer cannot drift from the migrations. */
export async function describeSchema(
  db: RequestDatabase,
  includeStaging: boolean,
): Promise<z.infer<typeof describeSchemaOutput>> {
  const schemas = includeStaging ? [...SCHEMAS] : ["public"];

  const [tableResult, columnResult, keyResult, foreignKeyResult] =
    await Promise.all([
      db.query<TableRow>(
        `SELECT table_schema, table_name
           FROM information_schema.tables
          WHERE table_type = 'BASE TABLE'
            AND table_schema = ANY($1::text[])
          ORDER BY table_schema, table_name`,
        [schemas],
      ),
      db.query<ColumnRow>(
        `SELECT table_schema, table_name, column_name, data_type, is_nullable
           FROM information_schema.columns
          WHERE table_schema = ANY($1::text[])
          ORDER BY table_schema, table_name, ordinal_position`,
        [schemas],
      ),
      db.query<KeyRow>(
        `SELECT n.nspname AS schema,
                t.relname AS table_name,
                c.conname AS constraint_name,
                c.contype AS kind,
                array_agg(a.attname ORDER BY k.ord) AS columns
           FROM pg_constraint c
           JOIN pg_class t ON t.oid = c.conrelid
           JOIN pg_namespace n ON n.oid = t.relnamespace
           JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
           JOIN pg_attribute a
             ON a.attrelid = t.oid AND a.attnum = k.attnum
          WHERE c.contype IN ('p', 'u')
            AND n.nspname = ANY($1::text[])
          GROUP BY n.nspname, t.relname, c.conname, c.contype
          ORDER BY n.nspname, t.relname, c.conname`,
        [schemas],
      ),
      db.query<ForeignKeyRow>(
        `SELECT c.conname AS constraint_name,
                n.nspname AS schema,
                t.relname AS table_name,
                fn.nspname AS ref_schema,
                ft.relname AS ref_table
           FROM pg_constraint c
           JOIN pg_class t ON t.oid = c.conrelid
           JOIN pg_namespace n ON n.oid = t.relnamespace
           JOIN pg_class ft ON ft.oid = c.confrelid
           JOIN pg_namespace fn ON fn.oid = ft.relnamespace
          WHERE c.contype = 'f'
            AND n.nspname = ANY($1::text[])
          ORDER BY n.nspname, t.relname, c.conname`,
        [schemas],
      ),
    ]);

  const primaryKeys = new Map<string, Set<string>>();
  for (const row of keyResult.rows) {
    if (String(row.kind).trim() !== "p") continue;
    primaryKeys.set(
      `${row.schema}.${row.table_name}`,
      new Set(parseTextArray(row.columns)),
    );
  }

  const columnsByTable = new Map<string, z.infer<typeof schemaColumnSchema>[]>();
  for (const row of columnResult.rows) {
    const key = tableKey(row.table_schema, row.table_name);
    const columns = columnsByTable.get(key) ?? [];
    columns.push({
      name: row.column_name,
      type: row.data_type,
      nullable: row.is_nullable === "YES",
      primaryKey: primaryKeys.get(key)?.has(row.column_name) ?? false,
    });
    columnsByTable.set(key, columns);
  }

  const tables: SchemaTable[] = tableResult.rows.map((row) => ({
    schema: row.table_schema,
    name: row.table_name,
    columns: columnsByTable.get(tableKey(row.table_schema, row.table_name)) ?? [],
  }));

  const relationships: SchemaRelationship[] = foreignKeyResult.rows.map(
    (row) => ({
      from: tableKey(row.ref_schema, row.ref_table),
      to: tableKey(row.schema, row.table_name),
      kind: "one-to-many" as const,
    }),
  );

  const publicTables = tables.filter((table) => table.schema === "public");
  const stagingTables = tables.filter((table) => table.schema === "staging");
  const names = publicTables.map((table) => table.name).join(", ");

  const summary =
    `Stockroom's business database has ${publicTables.length} public ` +
    `table${publicTables.length === 1 ? "" : "s"} (${names}), joined by ` +
    `${relationships.length} foreign key${relationships.length === 1 ? "" : "s"}. ` +
    "Every row is scoped by `org_id`; the server sets it from the signed-in " +
    "company, so no question needs a company argument." +
    (stagingTables.length > 0
      ? ` The ${stagingTables.length} staging table${stagingTables.length === 1 ? "" : "s"} show the import and normalization steps.`
      : "");

  return { summary, tables, relationships };
}
