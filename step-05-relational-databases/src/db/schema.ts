/**
 * `describe_schema`: the read-only map a model gets before writing a query.
 *
 * The tables are the product, not this file's implementation: the model sees
 * names, types, keys and relationships, and from that can choose an approved
 * question or explain why none fits.
 */
import { z } from "zod";

import type { RequestDatabase } from "./client.ts";

export const describeSchemaInput = z.object({});

export const schemaColumnSchema = z.object({
  name: z.string(),
  type: z.string().describe("The Postgres data type, as Postgres spells it."),
  nullable: z.boolean(),
});

export const schemaForeignKeySchema = z.object({
  columns: z.array(z.string()),
  referencesTable: z.string().describe("The referenced table, as schema.table."),
  referencesColumns: z.array(z.string()),
});

export const schemaTableSchema = z.object({
  schema: z.string(),
  name: z.string(),
  note: z.string().optional().describe("A label, such as 'the old flat import'."),
  columns: z.array(schemaColumnSchema),
  primaryKey: z.array(z.string()).describe("The primary-key column names."),
  foreignKeys: z.array(schemaForeignKeySchema),
  uniqueConstraints: z
    .array(z.array(z.string()))
    .describe("Each entry is the column names of one UNIQUE constraint."),
});

export const describeSchemaOutput = z.object({
  summary: z.string().describe("A short, plain-language overview."),
  tables: z.array(schemaTableSchema),
});

export type SchemaTable = z.infer<typeof schemaTableSchema>;

type TableRow = { table_schema: string; table_name: string };
type ColumnRow = {
  table_schema: string;
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: "YES" | "NO";
};
type ConstraintRow = {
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
  columns: string[] | string;
  ref_schema: string;
  ref_table: string;
  ref_columns: string[] | string;
};

const SCHEMAS = ["public", "staging"] as const;

const tableKey = (schema: string, name: string) => `${schema}.${name}`;

function parseTextArray(value: string[] | string): string[] {
  if (Array.isArray(value)) return value;
  return value
    .replace(/^\{/, "")
    .replace(/\}$/, "")
    .split(",")
    .map((item) => item.replace(/^"|"$/g, "").trim())
    .filter((item) => item !== "");
}

export async function describeSchema(
  db: RequestDatabase,
): Promise<z.infer<typeof describeSchemaOutput>> {
  const schemas = [...SCHEMAS];

  const [tableResult, columnResult, constraintResult, foreignKeyResult] =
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
      db.query<ConstraintRow>(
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
                array_agg(a.attname ORDER BY k.ord) AS columns,
                fn.nspname AS ref_schema,
                ft.relname AS ref_table,
                array_agg(fa.attname ORDER BY k.ord) AS ref_columns
           FROM pg_constraint c
           JOIN pg_class t ON t.oid = c.conrelid
           JOIN pg_namespace n ON n.oid = t.relnamespace
           JOIN pg_class ft ON ft.oid = c.confrelid
           JOIN pg_namespace fn ON fn.oid = ft.relnamespace
           JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
           JOIN pg_attribute a
             ON a.attrelid = t.oid AND a.attnum = k.attnum
           JOIN pg_attribute fa
             ON fa.attrelid = ft.oid AND fa.attnum = c.confkey[k.ord]
          WHERE c.contype = 'f'
            AND n.nspname = ANY($1::text[])
          GROUP BY c.conname, n.nspname, t.relname, fn.nspname, ft.relname
          ORDER BY n.nspname, t.relname, c.conname`,
        [schemas],
      ),
    ]);

  const primaryKeys = new Map<string, string[]>();
  const uniqueConstraints = new Map<string, string[][]>();
  for (const row of constraintResult.rows) {
    const key = `${row.schema}.${row.table_name}`;
    const cols = parseTextArray(row.columns);
    if (String(row.kind).trim() === "p") {
      primaryKeys.set(key, cols);
    } else {
      const existing = uniqueConstraints.get(key) ?? [];
      existing.push(cols);
      uniqueConstraints.set(key, existing);
    }
  }

  const fksByTable = new Map<string, SchemaTable["foreignKeys"]>();
  for (const row of foreignKeyResult.rows) {
    const key = `${row.schema}.${row.table_name}`;
    const existing = fksByTable.get(key) ?? [];
    existing.push({
      columns: parseTextArray(row.columns),
      referencesTable: tableKey(row.ref_schema, row.ref_table),
      referencesColumns: parseTextArray(row.ref_columns),
    });
    fksByTable.set(key, existing);
  }

  const columnsByTable = new Map<string, z.infer<typeof schemaColumnSchema>[]>();
  for (const row of columnResult.rows) {
    const key = tableKey(row.table_schema, row.table_name);
    const columns = columnsByTable.get(key) ?? [];
    columns.push({
      name: row.column_name,
      type: row.data_type,
      nullable: row.is_nullable === "YES",
    });
    columnsByTable.set(key, columns);
  }

  const tables: SchemaTable[] = tableResult.rows.map((row) => {
    const key = tableKey(row.table_schema, row.table_name);
    const isStaging = row.table_schema === "staging" && row.table_name === "flat_sales";
    return {
      schema: row.table_schema,
      name: row.table_name,
      ...(isStaging ? { note: "the old flat import" } : {}),
      columns: columnsByTable.get(key) ?? [],
      primaryKey: primaryKeys.get(key) ?? [],
      foreignKeys: fksByTable.get(key) ?? [],
      uniqueConstraints: uniqueConstraints.get(key) ?? [],
    };
  });

  const publicTables = tables.filter((t) => t.schema === "public");
  const names = publicTables.map((t) => t.name).join(", ");
  const fkCount = tables.reduce((sum, t) => sum + t.foreignKeys.length, 0);

  const summary =
    `Stockroom's business database has ${publicTables.length} public ` +
    `table${publicTables.length === 1 ? "" : "s"} (${names}), joined by ` +
    `${fkCount} foreign key${fkCount === 1 ? "" : "s"}. ` +
    "Every row is scoped by `org_id`; the server sets it from the signed-in " +
    "company, so no question needs a company argument. " +
    "The staging schema holds the original flat import and normalization steps.";

  return { summary, tables };
}
