import { z } from 'zod';

const trackRequestSchema = z.object({
	url: z
		.string()
		.trim()
		.url()
		.refine((value) => {
			try {
				const parsed = new URL(value);
				return parsed.protocol === 'http:' || parsed.protocol === 'https:';
			} catch {
				return false;
			}
		}, 'URL must use http or https'),
	label: z.string().trim().min(1).max(120).optional(),
});

export type TrackRequest = z.infer<typeof trackRequestSchema>;

export function parseTrackRequest(input: unknown): TrackRequest {
	return trackRequestSchema.parse(input);
}

export function normalizeUrl(rawUrl: string): string {
	const url = new URL(rawUrl);
	url.hash = '';

	// remove trailing slash except for bare origin
	if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
		url.pathname = url.pathname.slice(0, -1);
	}

	return url.toString();
}

export function makeSiteId(normalizedUrl: string): string {
	return normalizedUrl;
}
