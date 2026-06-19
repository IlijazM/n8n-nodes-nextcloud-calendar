/** Minimal mailpit HTTP API client for asserting on captured invitation emails. */
import axios from 'axios';

const MAILPIT = () => process.env.MAILPIT_URL ?? 'http://localhost:8025';

export interface MailpitMessage {
	ID: string;
	Subject: string;
	To: Array<{ Address: string; Name: string }>;
	From: { Address: string; Name: string };
}

export async function clearMailpit(): Promise<void> {
	await axios.delete(`${MAILPIT()}/api/v1/messages`, { validateStatus: () => true });
}

export async function getMessages(): Promise<MailpitMessage[]> {
	const res = await axios.get(`${MAILPIT()}/api/v1/messages`, { validateStatus: () => true });
	return (res.data?.messages ?? []) as MailpitMessage[];
}

export async function waitForMessageTo(
	address: string,
	timeoutMs = 30000,
): Promise<MailpitMessage | null> {
	const target = address.toLowerCase();
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const messages = await getMessages();
		const hit = messages.find((m) =>
			(m.To ?? []).some((t) => t.Address?.toLowerCase() === target),
		);
		if (hit) return hit;
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	return null;
}
