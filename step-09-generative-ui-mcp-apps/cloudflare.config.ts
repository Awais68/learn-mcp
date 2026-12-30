import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { bindings, defineConfig } from "cf/config";

// Adapter for installed Vite/Vitest plugins. Edit only wrangler.jsonc; keep it
// valid JSON so this adapter needs no additional JSONC parser dependency.
const config: {
  name: string;
  main: string;
  compatibility_date: `${number}-${number}-${number}`;
  workers_dev: boolean;
  observability: { enabled: boolean };
  ai: { binding: string };
  secrets: { required: string[] };
  d1_databases: { binding: string; database_name: string; database_id: string }[];
  kv_namespaces: { binding: string; id: string }[];
  hyperdrive: { binding: string; id: string; localConnectionString: string }[];
} = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));

export default defineConfig({
  worker: {
    name: config.name,
    entrypoint: config.main,
    compatibilityDate: config.compatibility_date,
    workersDev: config.workers_dev,
    observability: config.observability,
    env: {
      [config.ai.binding]: bindings.ai(),
      ...Object.fromEntries(config.secrets.required.map(name => [name, bindings.secret()])),
      ...Object.fromEntries(config.d1_databases.map(db => [db.binding,
        bindings.d1({ name: db.database_name, id: db.database_id })])),
      ...Object.fromEntries(config.kv_namespaces.map(kv => [kv.binding,
        bindings.kv({ id: kv.id })])),
      ...Object.fromEntries(config.hyperdrive.map(hd => [hd.binding,
        bindings.hyperdrive({
          id: hd.id,
          dev: { connectionString:
            process.env[`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_${hd.binding}`]
            ?? hd.localConnectionString },
        })])),
    },
  },
});
