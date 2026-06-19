import { execSync } from 'node:child_process';
import path from 'node:path';

const COMPOSE_FILE = 'tests/integration/docker-compose.yml';
const projectRoot = path.resolve(__dirname, '..', '..');

function runVisible(cmd: string): void {
	execSync(cmd, { cwd: projectRoot, stdio: 'inherit' });
}

export async function setup(): Promise<void> {
	const port = process.env.NEXTCLOUD_PORT ?? '8080';
	const mailpitPort = process.env.MAILPIT_HTTP_PORT ?? '8025';
	const baseUrl = `http://localhost:${port}`;

	console.log('\n=== Calendar integration setup ===');

	console.log('Starting Nextcloud + mailpit containers...');
	runVisible(`docker compose -f ${COMPOSE_FILE} up -d`);

	process.env.NEXTCLOUD_URL = baseUrl;
	process.env.NEXTCLOUD_CAL_USER = 'admin';
	process.env.NEXTCLOUD_CAL_PASS = 'testpassword123';
	process.env.NEXTCLOUD_CAL_EMAIL = 'admin@example.com';
	process.env.MAILPIT_URL = `http://localhost:${mailpitPort}`;

	console.log('Waiting for Nextcloud to be ready...');
	runVisible('bash tests/integration/scripts/wait-for-nextcloud.sh');

	console.log('Configuring Nextcloud (SMTP, admin email, calendar)...');
	runVisible('bash tests/integration/scripts/configure-nextcloud.sh');

	console.log('=== Setup complete ===\n');
}

export async function teardown(): Promise<void> {
	console.log('\n=== Calendar integration teardown ===');
	try {
		runVisible(`docker compose -f ${COMPOSE_FILE} down --remove-orphans`);
	} catch {
		console.warn('Warning: docker compose down encountered an error');
	}
	console.log('=== Teardown complete ===\n');
}

/** Run Nextcloud's due background jobs (flushes any queued mail). */
export function flushNextcloudJobs(): void {
	try {
		execSync(`docker compose -f ${COMPOSE_FILE} exec -T nextcloud php occ background:cron`, {
			cwd: projectRoot,
			stdio: 'ignore',
		});
	} catch {
		// best-effort
	}
}
