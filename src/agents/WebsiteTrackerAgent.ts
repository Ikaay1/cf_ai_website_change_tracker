import { DurableObject } from 'cloudflare:workers';
import { analyzeTextChange } from '../services/diff';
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

export class WebsiteTrackerAgent extends DurableObject {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);

		ctx.blockConcurrencyWhile(async () => {
			this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS tracked_sites (
          id TEXT PRIMARY KEY,
          url TEXT NOT NULL,
          label TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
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

		if (request.method === 'GET' && url.pathname === '/snapshots/previous') {
			const snapshot = this.getPreviousSnapshot();

			if (!snapshot) {
				return Response.json({ ok: false, error: 'Previous snapshot not found' }, { status: 404 });
			}

			return Response.json({ ok: true, snapshot });
		}

		return Response.json({ ok: false, error: 'Not found' }, { status: 404 });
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
        INSERT INTO tracked_sites (id, url, label, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `,
			input.siteId,
			input.url,
			label,
			now,
			now,
		);

		return {
			id: input.siteId,
			url: input.url,
			label,
			createdAt: now,
			updatedAt: now,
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

		const site = this.getSite();
		if (site) {
			this.ctx.storage.sql.exec(
				`
          UPDATE tracked_sites
          SET updated_at = ?
          WHERE id = ?
        `,
				now,
				site.id,
			);
		}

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
		}>(
			`
        SELECT id, url, label, created_at, updated_at
        FROM tracked_sites
        LIMIT 1
      `,
		);

		const rows = Array.from(result);
		const row = rows[0];

		if (!row) {
			return null;
		}

		return {
			id: row.id,
			url: row.url,
			label: row.label,
			createdAt: row.created_at,
			updatedAt: row.updated_at,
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

		const rows = Array.from(result);
		const row = rows[0];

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

	private getPreviousSnapshot(): SnapshotRecord | null {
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
        LIMIT 1 OFFSET 1
      `,
		);

		const rows = Array.from(result);
		const row = rows[0];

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
