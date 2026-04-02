import { DurableObject } from 'cloudflare:workers';
import { generateChangeSummary } from '../services/ai';
import { analyzeTextChange } from '../services/diff';
import { sha256Hex } from '../lib/hash';
import { fetchRenderedPageContent } from '../services/browser';
import type { Env } from '../types/env';
import type { SnapshotRecord } from '../types/snapshot';
import type { TrackedSite } from '../types/tracker';

type CreateSiteInput = {
	siteId: string;
	url: string;
	label?: string;
};

type SaveSnapshotInput = {
	siteId: string;
	rawText: string;
	contentHash: string;
	changeSummary?: string | null;
};

type ScheduleInput = {
	intervalMinutes: number;
	enabled: boolean;
};

export class WebsiteTrackerAgent extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);

		ctx.blockConcurrencyWhile(async () => {
			this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS tracked_sites (
          id TEXT PRIMARY KEY,
          url TEXT NOT NULL,
          label TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          auto_check_enabled INTEGER NOT NULL DEFAULT 0,
          check_interval_minutes INTEGER,
          last_checked_at TEXT
        )
      `);

			this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS snapshots (
          id TEXT PRIMARY KEY,
          site_id TEXT NOT NULL,
          fetched_at TEXT NOT NULL,
          content_hash TEXT NOT NULL,
          raw_text TEXT NOT NULL,
          change_status TEXT NOT NULL,
          change_summary TEXT,
          FOREIGN KEY (site_id) REFERENCES tracked_sites(id)
        )
      `);
		});
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (request.method === 'POST' && url.pathname === '/create') {
			const body = (await request.json()) as CreateSiteInput;
			const site = this.createOrUpdateSite(body);
			return Response.json({ ok: true, site });
		}

		if (request.method === 'GET' && url.pathname === '/site') {
			const site = this.getSite();
			if (!site) {
				return Response.json({ ok: false, error: 'Site not found' }, { status: 404 });
			}
			return Response.json({ ok: true, site });
		}

		if (request.method === 'POST' && url.pathname === '/snapshots') {
			const body = (await request.json()) as SaveSnapshotInput;
			const snapshot = this.saveSnapshot(body);
			return Response.json({ ok: true, snapshot });
		}

		if (request.method === 'GET' && url.pathname === '/snapshots/latest') {
			const snapshot = this.getLatestSnapshot();
			if (!snapshot) {
				return Response.json({ ok: false, error: 'Snapshot not found' }, { status: 404 });
			}
			return Response.json({ ok: true, snapshot });
		}

		if (request.method === 'POST' && url.pathname === '/schedule') {
			const body = (await request.json()) as ScheduleInput;
			const site = this.updateSchedule(body);

			if (body.enabled) {
				await this.scheduleNextAlarm(body.intervalMinutes);
			} else {
				await this.ctx.storage.deleteAlarm();
			}

			return Response.json({ ok: true, site });
		}

		if (request.method === 'POST' && url.pathname === '/run-check') {
			const result = await this.runAutomatedCheck();
			return Response.json({ ok: true, result });
		}

		return Response.json({ ok: false, error: 'Not found' }, { status: 404 });
	}

	async alarm(): Promise<void> {
		const site = this.getSite();

		if (!site || !site.autoCheckEnabled || !site.checkIntervalMinutes) {
			return;
		}

		await this.runAutomatedCheck();
		await this.scheduleNextAlarm(site.checkIntervalMinutes);
	}

	private createOrUpdateSite(input: CreateSiteInput): TrackedSite {
		const now = new Date().toISOString();
		const existing = this.getSite();

		if (existing) {
			const nextLabel = input.label?.trim() || existing.label;

			this.ctx.storage.sql.exec(
				`
          UPDATE tracked_sites
          SET url = ?, label = ?, updated_at = ?
          WHERE id = ?
        `,
				input.url,
				nextLabel,
				now,
				existing.id,
			);

			return {
				...existing,
				url: input.url,
				label: nextLabel ?? null,
				updatedAt: now,
			};
		}

		const label = input.label?.trim() || null;

		this.ctx.storage.sql.exec(
			`
        INSERT INTO tracked_sites (
          id, url, label, created_at, updated_at, auto_check_enabled, check_interval_minutes, last_checked_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
			input.siteId,
			input.url,
			label,
			now,
			now,
			0,
			null,
			null,
		);

		return {
			id: input.siteId,
			url: input.url,
			label,
			createdAt: now,
			updatedAt: now,
			autoCheckEnabled: false,
			checkIntervalMinutes: null,
			lastCheckedAt: null,
		};
	}

	private updateSchedule(input: ScheduleInput): TrackedSite {
		const site = this.getSite();
		if (!site) {
			throw new Error('Cannot schedule a site that does not exist');
		}

		const now = new Date().toISOString();
		const interval = input.enabled ? input.intervalMinutes : null;

		this.ctx.storage.sql.exec(
			`
        UPDATE tracked_sites
        SET auto_check_enabled = ?, check_interval_minutes = ?, updated_at = ?
        WHERE id = ?
      `,
			input.enabled ? 1 : 0,
			interval,
			now,
			site.id,
		);

		return {
			...site,
			autoCheckEnabled: input.enabled,
			checkIntervalMinutes: interval,
			updatedAt: now,
		};
	}

	private async scheduleNextAlarm(intervalMinutes: number): Promise<void> {
		const nextRun = Date.now() + intervalMinutes * 60 * 1000;
		await this.ctx.storage.setAlarm(nextRun);
	}

	private async runAutomatedCheck(): Promise<{
		site: TrackedSite;
		snapshot: SnapshotRecord;
		usedAI: boolean;
		title: string;
		finalUrl: string;
	}> {
		const site = this.getSite();
		if (!site) {
			throw new Error('Tracked site not found');
		}

		const previousSnapshot = this.getLatestSnapshot();
		const pageContent = await fetchRenderedPageContent(this.env, site.url);
		const contentHash = await sha256Hex(pageContent.text);

		let aiSummary: string | null = null;

		if (previousSnapshot && previousSnapshot.contentHash !== contentHash && previousSnapshot.rawText !== pageContent.text) {
			const diff = analyzeTextChange(previousSnapshot.rawText, pageContent.text);

			aiSummary = await generateChangeSummary(this.env, {
				siteUrl: site.url,
				previousText: previousSnapshot.rawText,
				currentText: pageContent.text,
				deterministicSummary: diff.summary,
			});
		}

		const snapshot = this.saveSnapshot({
			siteId: site.id,
			rawText: pageContent.text,
			contentHash,
			changeSummary: aiSummary,
		});

		const checkedAt = new Date().toISOString();
		this.ctx.storage.sql.exec(
			`
        UPDATE tracked_sites
        SET last_checked_at = ?, updated_at = ?
        WHERE id = ?
      `,
			checkedAt,
			checkedAt,
			site.id,
		);

		const refreshedSite = this.getSite();
		if (!refreshedSite) {
			throw new Error('Tracked site disappeared after check');
		}

		return {
			site: refreshedSite,
			snapshot,
			usedAI: aiSummary !== null,
			title: pageContent.title,
			finalUrl: pageContent.finalUrl,
		};
	}

	private saveSnapshot(input: SaveSnapshotInput): SnapshotRecord {
		const now = new Date().toISOString();
		const snapshotId = crypto.randomUUID();
		const previousSnapshot = this.getLatestSnapshot();

		const diff = analyzeTextChange(previousSnapshot?.rawText ?? null, input.rawText);

		this.ctx.storage.sql.exec(
			`
        INSERT INTO snapshots (
          id,
          site_id,
          fetched_at,
          content_hash,
          raw_text,
          change_status,
          change_summary
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
			snapshotId,
			input.siteId,
			now,
			input.contentHash,
			input.rawText,
			diff.changeStatus,
			input.changeSummary ?? diff.summary,
		);

		return {
			id: snapshotId,
			siteId: input.siteId,
			fetchedAt: now,
			contentHash: input.contentHash,
			rawText: input.rawText,
			changeStatus: diff.changeStatus,
			changeSummary: input.changeSummary ?? diff.summary,
		};
	}

	private getSite(): TrackedSite | null {
		const result = this.ctx.storage.sql.exec<{
			id: string;
			url: string;
			label: string | null;
			created_at: string;
			updated_at: string;
			auto_check_enabled: number;
			check_interval_minutes: number | null;
			last_checked_at: string | null;
		}>(
			`
        SELECT
          id,
          url,
          label,
          created_at,
          updated_at,
          auto_check_enabled,
          check_interval_minutes,
          last_checked_at
        FROM tracked_sites
        LIMIT 1
      `,
		);

		const row = Array.from(result)[0];
		if (!row) {
			return null;
		}

		return {
			id: row.id,
			url: row.url,
			label: row.label,
			createdAt: row.created_at,
			updatedAt: row.updated_at,
			autoCheckEnabled: row.auto_check_enabled === 1,
			checkIntervalMinutes: row.check_interval_minutes,
			lastCheckedAt: row.last_checked_at,
		};
	}

	private getLatestSnapshot(): SnapshotRecord | null {
		const result = this.ctx.storage.sql.exec<{
			id: string;
			site_id: string;
			fetched_at: string;
			content_hash: string;
			raw_text: string;
			change_status: 'first_snapshot' | 'changed' | 'unchanged' | 'error';
			change_summary: string | null;
		}>(
			`
        SELECT
          id,
          site_id,
          fetched_at,
          content_hash,
          raw_text,
          change_status,
          change_summary
        FROM snapshots
        ORDER BY fetched_at DESC
        LIMIT 1
      `,
		);

		const row = Array.from(result)[0];
		if (!row) {
			return null;
		}

		return {
			id: row.id,
			siteId: row.site_id,
			fetchedAt: row.fetched_at,
			contentHash: row.content_hash,
			rawText: row.raw_text,
			changeStatus: row.change_status,
			changeSummary: row.change_summary,
		};
	}
}
