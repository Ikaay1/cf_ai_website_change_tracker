import { DurableObject } from 'cloudflare:workers';
import type { TrackedSite } from '../types/tracker';

type CreateSiteInput = {
	siteId: string;
	url: string;
	label?: string;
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
		});
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (request.method === 'POST' && url.pathname === '/create') {
			const body = (await request.json()) as CreateSiteInput;
			const site = this.createOrUpdateSite(body);

			return Response.json({
				ok: true,
				site,
			});
		}

		if (request.method === 'GET' && url.pathname === '/site') {
			const site = this.getSite();

			if (!site) {
				return Response.json({ ok: false, error: 'Site not found' }, { status: 404 });
			}

			return Response.json({
				ok: true,
				site,
			});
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
}
