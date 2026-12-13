import { bindings, defineConfig } from "cf/config";
import { loadEnvFile, databaseUrl } from "./scripts/env.ts";

// In local dev and tests, Hyperdrive is simulated by miniflare and needs a
// real connection string. In production the Hyperdrive service handles it.
let localConnectionString = "postgresql://localhost/placeholder";
try {
	loadEnvFile(".dev.vars");
	localConnectionString = databaseUrl();
} catch {
	// .dev.vars may not exist yet (first clone). The placeholder is harmless
	// because the Worker code falls back to DATABASE_URL anyway.
}

export default defineConfig({
	worker: {
		name: "learn-mcp-step-06",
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
				id: "74fef161c2ad4c5aa9df412a7eda72f5",
				dev: {
					connectionString: localConnectionString,
				},
			}),
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-06-auth",
				id: "4352691f-bb82-4528-8a56-c5bca7be5f78",
			}),
		},
	},
});
