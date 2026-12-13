import { bindings, defineConfig } from "cf/config";
import { loadEnvFile, databaseUrl } from "./scripts/env.ts";

// In local dev and tests, Hyperdrive is simulated by miniflare and needs a
// real connection string. In production the Hyperdrive service handles it.
let localConnectionString = "postgresql://localhost/placeholder";
let localEnterpriseConnectionString = "postgresql://localhost/enterprise_placeholder";
try {
	loadEnvFile(".dev.vars");
	localConnectionString = databaseUrl();
	localEnterpriseConnectionString = databaseUrl("ENTERPRISE_DATABASE_URL");
} catch {
	// .dev.vars may not exist yet (first clone). The placeholder is harmless
	// because the Worker code falls back to DATABASE_URL anyway.
	const shared = process.env.DATABASE_URL;
	const enterprise = process.env.ENTERPRISE_DATABASE_URL;
	if (shared) localConnectionString = shared;
	if (enterprise) localEnterpriseConnectionString = enterprise;
}

export default defineConfig({
	worker: {
		name: "learn-mcp-step-07",
		compatibilityDate: "2026-12-13",
		entrypoint: "src/index.ts",
		workersDev: true,
		observability: {
			enabled: true,
		},
		env: {
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			HYPERDRIVE: bindings.hyperdrive({
				id: "REPLACE_WITH_STEP_07_HYPERDRIVE_ID",
				dev: {
					connectionString: localConnectionString,
				},
			}),
			ENTERPRISE_HYPERDRIVE: bindings.hyperdrive({
				id: "REPLACE_WITH_STEP_07_ENTERPRISE_HYPERDRIVE_ID",
				dev: {
					connectionString: localEnterpriseConnectionString,
				},
			}),
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-07-auth",
				id: "REPLACE_WITH_STEP_07_AUTH_D1_ID",
			}),
			SETTINGS_KV: bindings.kv({
				id: "REPLACE_WITH_STEP_07_SETTINGS_KV_ID",
			}),
		},
	},
});
