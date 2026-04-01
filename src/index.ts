import { WebsiteTrackerAgent } from './agents/WebsiteTrackerAgent';
import type { Env } from './types/env';

export { WebsiteTrackerAgent };

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);

		// Health check
		if (url.pathname === '/health') {
			return Response.json({
				ok: true,
				service: 'website-change-tracker',
				time: new Date().toISOString(),
			});
		}

		// Simple agent connectivity test
		if (url.pathname === '/agent-test') {
			const id = env.WEBSITE_TRACKER_AGENT.idFromName('test');
			const stub = env.WEBSITE_TRACKER_AGENT.get(id);

			return stub.fetch('http://internal/');
		}

		return Response.json({ ok: false, error: 'Not found' }, { status: 404 });
	},
} satisfies ExportedHandler<Env>;
