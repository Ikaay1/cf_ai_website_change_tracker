export interface SnapshotRecord {
	id: string;
	siteId: string;
	fetchedAt: string;
	contentHash: string;
	rawText: string;
	changeStatus: 'first_snapshot' | 'changed' | 'unchanged' | 'error';
	changeSummary: string | null;
}
