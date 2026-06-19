import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// Fast, no-network unit tier — the iCal/recurrence engine against fixtures.
		include: ['tests/unit/**/*.test.ts'],
		testTimeout: 10000,
	},
});
