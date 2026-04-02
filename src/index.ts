import { ZodError } from 'zod';
import { WebsiteTrackerAgent } from './agents/WebsiteTrackerAgent';
import { sha256Hex } from './lib/hash';
import { makeSiteId, normalizeUrl, parseScheduleRequest, parseTrackRequest } from './lib/validate';
import { fetchRenderedPageContent } from './services/browser';
import { generateChangeSummary } from './services/ai';
import { analyzeTextChange } from './services/diff';
import type { Env } from './types/env';
import type { SnapshotRecord } from './types/snapshot';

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

				const stub = env.WEBSITE_TRACKER_AGENT.get(env.WEBSITE_TRACKER_AGENT.idFromName(siteId));

				return await stub.fetch('http://internal/create', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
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

				const stub = env.WEBSITE_TRACKER_AGENT.get(env.WEBSITE_TRACKER_AGENT.idFromName(siteId));

				await stub.fetch('http://internal/create', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						siteId,
						url: normalizedUrl,
						label: parsed.label,
					}),
				});

				const pageContent = await fetchRenderedPageContent(env, normalizedUrl);
				const contentHash = await sha256Hex(pageContent.text);

				const latestSnapshotResponse = await stub.fetch('http://internal/snapshots/latest');

				let previousSnapshot: SnapshotRecord | null = null;
				if (latestSnapshotResponse.ok) {
					const latestJson = (await latestSnapshotResponse.json()) as {
						ok: boolean;
						snapshot: SnapshotRecord;
					};
					previousSnapshot = latestJson.snapshot;
				}

				let aiSummary: string | null = null;

				if (previousSnapshot && previousSnapshot.contentHash !== contentHash && previousSnapshot.rawText !== pageContent.text) {
					const diff = analyzeTextChange(previousSnapshot.rawText, pageContent.text);

					aiSummary = await generateChangeSummary(env, {
						siteUrl: normalizedUrl,
						previousText: previousSnapshot.rawText,
						currentText: pageContent.text,
						deterministicSummary: diff.summary,
					});
				}

				const saveResponse = await stub.fetch('http://internal/snapshots', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						siteId,
						rawText: pageContent.text,
						contentHash,
						changeSummary: aiSummary,
					}),
				});

				const saved = (await saveResponse.json()) as {
					ok: boolean;
					snapshot: SnapshotRecord;
				};

				return json({
					ok: true,
					siteId,
					finalUrl: pageContent.finalUrl,
					title: pageContent.title,
					textLength: pageContent.text.length,
					usedAI: aiSummary !== null,
					snapshot: {
						...saved.snapshot,
						rawTextPreview: pageContent.text.slice(0, 300),
					},
				});
			} catch (error) {
				return handleError(error);
			}
		}

		if (request.method === 'POST' && url.pathname === '/schedule') {
			try {
				const body = await request.json();
				const parsed = parseScheduleRequest(body);
				const normalizedUrl = normalizeUrl(parsed.url);
				const siteId = makeSiteId(normalizedUrl);

				const stub = env.WEBSITE_TRACKER_AGENT.get(env.WEBSITE_TRACKER_AGENT.idFromName(siteId));

				await stub.fetch('http://internal/create', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						siteId,
						url: normalizedUrl,
					}),
				});

				return await stub.fetch('http://internal/schedule', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						intervalMinutes: parsed.intervalMinutes,
						enabled: parsed.enabled,
					}),
				});
			} catch (error) {
				return handleError(error);
			}
		}

		if (request.method === 'POST' && url.pathname === '/run-check') {
			try {
				const body = await request.json();
				const parsed = parseTrackRequest(body);
				const normalizedUrl = normalizeUrl(parsed.url);
				const siteId = makeSiteId(normalizedUrl);

				const stub = env.WEBSITE_TRACKER_AGENT.get(env.WEBSITE_TRACKER_AGENT.idFromName(siteId));

				return await stub.fetch('http://internal/run-check', {
					method: 'POST',
				});
			} catch (error) {
				return handleError(error);
			}
		}

		return json({ ok: false, error: 'Not found' }, { status: 404 });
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
