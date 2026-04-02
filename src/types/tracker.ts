export interface TrackedSite {
	id: string;
	url: string;
	label: string | null;
	createdAt: string;
	updatedAt: string;
	autoCheckEnabled: boolean;
	checkIntervalMinutes: number | null;
	lastCheckedAt: string | null;
}
