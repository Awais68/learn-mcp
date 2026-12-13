import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "learn-mcp-step-05",
		compatibilityDate: "2026-12-13",
		entrypoint: "src/index.ts",
		workersDev: true,
		observability: {
			enabled: true,
		},
		env: {
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-05-auth",
				id: "4352691f-bb82-4528-8a56-c5bca7be5f78",
			}),
			NOTES: bindings.kv({
				id: "b1a0ec2100384007a8b6ce25a5c2efc6",
			}),
		},
	},
});
