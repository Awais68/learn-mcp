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

// Replace the step-08 resource IDs below before deploying; see NOTES.md.
// Never reuse step-07 IDs: those resources must remain independent.
export default defineConfig({
	worker: {
		name: "learn-mcp-step-08",
		compatibilityDate: "2026-12-13",
		entrypoint: "src/index.ts",
		workersDev: true,
		observability: {
			enabled: true,
		},
		env: {
			AI: bindings.ai(),
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			HYPERDRIVE: bindings.hyperdrive({
				id: "a6361a3789884a148ab0182bdf2bae47",
				dev: {
					connectionString: localConnectionString,
				},
			}),
			ENTERPRISE_HYPERDRIVE: bindings.hyperdrive({
				id: "7a1d7531ce1744e18863695bb09cb194",
				dev: {
					connectionString: localEnterpriseConnectionString,
				},
			}),
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-08-auth",
				id: "2744bb96-8c5d-4a19-9d32-4ea228928c8a",
			}),
			SETTINGS_KV: bindings.kv({
				id: "8988bd5f369443b683d5f13ce074e744",
			}),
		},
	},
});
