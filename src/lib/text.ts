export function normalizeExtractedText(input: string): string {
	return input
		.replace(/\s+/g, ' ')
		.replace(/\u0000/g, '')
		.trim();
}

export function truncateText(input: string, maxLength = 20000): string {
	if (input.length <= maxLength) {
		return input;
	}

	return input.slice(0, maxLength);
}
