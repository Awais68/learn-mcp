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
				id: "4f09a7727a7c47d6b2ad80aa44862480",
				dev: {
					connectionString: localConnectionString,
				},
			}),
			ENTERPRISE_HYPERDRIVE: bindings.hyperdrive({
				id: "226a548366514511923a76f7b0524fe4",
				dev: {
					connectionString: localEnterpriseConnectionString,
				},
			}),
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-07-auth",
				id: "bfa809fd-c464-4155-8528-559af63587a3",
			}),
			SETTINGS_KV: bindings.kv({
				id: "77448e10a7c54bfeaffb72cc60016be2",
			}),
		},
	},
});
