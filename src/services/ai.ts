import type { Env } from '../types/env';

export interface AIChangeSummaryInput {
	siteUrl: string;
	previousText: string;
	currentText: string;
	deterministicSummary: string;
}

export async function generateChangeSummary(env: Env, input: AIChangeSummaryInput): Promise<string> {
	const previousExcerpt = clipMiddle(input.previousText, 2500);
	const currentExcerpt = clipMiddle(input.currentText, 2500);

	const response = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
		messages: [
			{
				role: 'system',
				content: 'You summarize website changes. Be concise, factual, and avoid guessing beyond the text. Return JSON only.',
			},
			{
				role: 'user',
				content: [
					`Website URL: ${input.siteUrl}`,
					`Deterministic summary: ${input.deterministicSummary}`,
					'',
					'Previous snapshot excerpt:',
					previousExcerpt,
					'',
					'Current snapshot excerpt:',
					currentExcerpt,
					'',
					'Return a JSON object with this shape:',
					'{ "summary": string }',
					'',
					'The summary should be 1-2 sentences and describe the most likely meaningful changes.',
				].join('\n'),
			},
		],
		response_format: {
			type: 'json_schema',
			json_schema: {
				type: 'object',
				properties: {
					summary: { type: 'string' },
				},
				required: ['summary'],
			},
		},
		temperature: 0.2,
		max_tokens: 180,
	});

	const parsed = safeParseAIResponse(response);

	return parsed?.summary?.trim() ? parsed.summary.trim() : input.deterministicSummary;
}

function clipMiddle(input: string, maxLength: number): string {
	if (input.length <= maxLength) {
		return input;
	}

	const half = Math.floor((maxLength - 20) / 2);
	return `${input.slice(0, half)}\n\n[...trimmed...]\n\n${input.slice(-half)}`;
}

function safeParseAIResponse(response: unknown): { summary?: string } | null {
	if (
		typeof response === 'object' &&
		response !== null &&
		'response' in response &&
		typeof (response as { response?: unknown }).response === 'string'
	) {
		try {
			return JSON.parse((response as { response: string }).response) as {
				summary?: string;
			};
		} catch {
			return null;
		}
	}

	return null;
}
