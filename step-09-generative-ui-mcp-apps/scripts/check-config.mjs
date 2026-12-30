import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import config from "../cloudflare.config.ts";

// Check the actual exported adapter, not a second hand-maintained fixture.
const wrangler = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
const worker = config.worker;
assert.equal(worker.name, wrangler.name, "worker name drift");
assert.equal(worker.entrypoint, wrangler.main, "entrypoint drift");
assert.equal(worker.compatibilityDate, wrangler.compatibility_date, "compatibility date drift");
assert.equal(worker.workersDev, wrangler.workers_dev, "workers.dev drift");
assert.deepEqual(worker.observability, wrangler.observability, "observability drift");
const expected = {
  [wrangler.ai.binding]: { type: "ai" },
  ...Object.fromEntries(wrangler.secrets.required.map(name => [name, { type: "secret" }])),
  ...Object.fromEntries(wrangler.d1_databases.map(db => [db.binding,
    { type: "d1", name: db.database_name, id: db.database_id }])),
  ...Object.fromEntries(wrangler.kv_namespaces.map(kv => [kv.binding,
    { type: "kv", id: kv.id }])),
  ...Object.fromEntries(wrangler.hyperdrive.map(hd => [hd.binding, {
    type: "hyperdrive", id: hd.id,
    dev: { connectionString: process.env[`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_${hd.binding}`]
      ?? hd.localConnectionString },
  }])),
};
// Avoid printing binding values, which can contain locally supplied credentials.
assert.deepEqual(Object.keys(worker.env).sort(), Object.keys(expected).sort(), "binding names drift");
for (const name of Object.keys(expected)) {
  assert.ok(JSON.stringify(worker.env[name]) === JSON.stringify(expected[name]), `${name} binding configuration drift`);
}
console.log("Config parity passed: worker name, entrypoint, date, workers.dev, observability, binding names, resource IDs, secrets and local Hyperdrive settings.");
