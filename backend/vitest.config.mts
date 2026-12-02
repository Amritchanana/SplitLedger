import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { globals: true, environment: 'node', include: ['tests/**/*.test.ts'], maxWorkers: 1, testTimeout: 15000 } });
