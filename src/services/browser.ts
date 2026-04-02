import puppeteer from '@cloudflare/puppeteer';
import { normalizeExtractedText, truncateText } from '../lib/text';
import type { Env } from '../types/env';

export interface FetchedPageContent {
	finalUrl: string;
	title: string;
	text: string;
}

export async function fetchRenderedPageContent(env: Env, targetUrl: string): Promise<FetchedPageContent> {
	const browser = await puppeteer.launch(env.BROWSER);

	try {
		const page = await browser.newPage();

		await page.goto(targetUrl, {
			waitUntil: 'networkidle2',
			timeout: 30_000,
		});

		await page.waitForSelector('body', { timeout: 10_000 });

		const result = await page.evaluate(() => {
			const title = document.title ?? '';
			const bodyText = document.body?.innerText ?? '';
			const finalUrl = window.location.href;

			return {
				title,
				bodyText,
				finalUrl,
			};
		});

		const normalized = truncateText(normalizeExtractedText([result.title, result.bodyText].filter(Boolean).join('\n\n')));

		return {
			finalUrl: result.finalUrl,
			title: result.title,
			text: normalized,
		};
	} finally {
		await browser.close();
	}
}
