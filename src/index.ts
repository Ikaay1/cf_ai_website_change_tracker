import { ZodError } from 'zod';
import { WebsiteTrackerAgent } from './agents/WebsiteTrackerAgent';
import { sha256Hex } from './lib/hash';
import { makeSiteId, normalizeUrl, parseTrackRequest } from './lib/validate';
import { fetchRenderedPageContent } from './services/browser';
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

				return await stub.fetch('http://internal/create', {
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
			} catch (error) {
				return handleError(error);
			}
		}

		if (request.method === 'POST' && url.pathname === '/snapshot') {
			try {
				const body = await request.json();
				const parsed = parseTrackRequest(body);
				const normalizedUrl = normalizeUrl(parsed.url);
				const siteId = makeSiteId(normalizedUrl);

				const id = env.WEBSITE_TRACKER_AGENT.idFromName(siteId);
				const stub = env.WEBSITE_TRACKER_AGENT.get(id);

				await stub.fetch('http://internal/create', {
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

				const pageContent = await fetchRenderedPageContent(env, normalizedUrl);
				const contentHash = await sha256Hex(pageContent.text);

				const saveResponse = await stub.fetch('http://internal/snapshots', {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
					},
					body: JSON.stringify({
						siteId,
						rawText: pageContent.text,
						contentHash,
					}),
				});

				const saved = (await saveResponse.json()) as {
					ok: boolean;
					snapshot: {
						id: string;
						siteId: string;
						fetchedAt: string;
						contentHash: string;
						rawText: string;
						changeStatus: string;
						changeSummary: string | null;
					};
				};

				return json({
					ok: true,
					siteId,
					finalUrl: pageContent.finalUrl,
					title: pageContent.title,
					textLength: pageContent.text.length,
					snapshot: {
						...saved.snapshot,
						rawTextPreview: pageContent.text.slice(0, 300),
					},
				});
			} catch (error) {
				return handleError(error);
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

function handleError(error: unknown): Response {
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

	console.error('Request failed', error);

	return json(
		{
			ok: false,
			error: 'Internal server error',
		},
		{ status: 500 },
	);
}
