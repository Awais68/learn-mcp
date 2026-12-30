import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/widgets-*.test.ts'], environment: 'node', testTimeout: 10_000 } });
