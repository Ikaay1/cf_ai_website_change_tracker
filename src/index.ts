import { ZodError } from 'zod';
import { WebsiteTrackerAgent } from './agents/WebsiteTrackerAgent';
import { makeSiteId, normalizeUrl, parseTrackRequest } from './lib/validate';
import type { Env } from './types/env';

export { WebsiteTrackerAgent };

function json(data: unknown, init?: ResponseInit): Response {
	return new Response(JSON.stringify(data, null, 2), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
		},
		...init,
	});
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);

		if (request.method === 'GET' && url.pathname === '/health') {
			return json({
				ok: true,
				service: 'website-change-tracker',
				time: new Date().toISOString(),
			});
		}

		if (request.method === 'POST' && url.pathname === '/track') {
			try {
				const body = await request.json();
				const parsed = parseTrackRequest(body);
				const normalizedUrl = normalizeUrl(parsed.url);
				const siteId = makeSiteId(normalizedUrl);

				const id = env.WEBSITE_TRACKER_AGENT.idFromName(siteId);
				const stub = env.WEBSITE_TRACKER_AGENT.get(id);

				const response = await stub.fetch('http://internal/create', {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
					},
					body: JSON.stringify({
						siteId,
						url: normalizedUrl,
						label: parsed.label,
					}),
				});

				return response;
			} catch (error) {
				if (error instanceof ZodError) {
					return json(
						{
							ok: false,
							error: 'Invalid request body',
							details: error.issues,
						},
						{ status: 400 },
					);
				}

				if (error instanceof SyntaxError) {
					return json(
						{
							ok: false,
							error: 'Request body must be valid JSON',
						},
						{ status: 400 },
					);
				}

				console.error('POST /track failed', error);

				return json(
					{
						ok: false,
						error: 'Internal server error',
					},
					{ status: 500 },
				);
			}
		}

		if (request.method === 'GET' && url.pathname === '/agent-test') {
			const id = env.WEBSITE_TRACKER_AGENT.idFromName('test');
			const stub = env.WEBSITE_TRACKER_AGENT.get(id);
			return stub.fetch('http://internal/site');
		}

		return json(
			{
				ok: false,
				error: 'Not found',
			},
			{ status: 404 },
		);
	},
} satisfies ExportedHandler<Env>;
