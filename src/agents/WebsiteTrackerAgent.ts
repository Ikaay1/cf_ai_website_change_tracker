import { DurableObject } from 'cloudflare:workers';

export class WebsiteTrackerAgent extends DurableObject {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
	}

	async fetch(_request: Request): Promise<Response> {
		return Response.json({
			ok: true,
			agent: 'website-tracker',
		});
	}
}
