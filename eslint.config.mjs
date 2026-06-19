// This node depends on tsdav (CalDAV) and ical.js at runtime, so it ships runtime
// dependencies and is intended for self-hosted n8n (not n8n Cloud verification).
// Use the non-cloud config, which keeps the node UX/correctness rules but drops the
// "no runtime dependencies / no restricted imports" Cloud-eligibility checks.
import { configWithoutCloudSupport } from '@n8n/node-cli/eslint';

export default [
	// Test infrastructure and Vitest configs are not part of the shipped node.
	{
		ignores: ['tests/**', 'vitest.integration.config.ts', 'vitest.unit.config.ts'],
	},
	...configWithoutCloudSupport,
	// Self-hosted node: tsdav + ical.js are real runtime dependencies that n8n
	// installs with the package. Cloud verification is explicitly not a goal.
	{
		rules: {
			'@n8n/community-nodes/no-runtime-dependencies': 'off',
		},
	},
];
