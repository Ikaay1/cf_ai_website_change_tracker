export interface DiffAnalysis {
	changeStatus: 'first_snapshot' | 'changed' | 'unchanged';
	previousLength: number;
	currentLength: number;
	sharedPrefixLength: number;
	sharedSuffixLength: number;
	changedCharactersEstimate: number;
	summary: string;
}

export function analyzeTextChange(previousText: string | null, currentText: string): DiffAnalysis {
	if (previousText === null) {
		return {
			changeStatus: 'first_snapshot',
			previousLength: 0,
			currentLength: currentText.length,
			sharedPrefixLength: 0,
			sharedSuffixLength: 0,
			changedCharactersEstimate: currentText.length,
			summary: `First snapshot saved. Captured ${currentText.length} characters of text.`,
		};
	}

	if (previousText === currentText) {
		return {
			changeStatus: 'unchanged',
			previousLength: previousText.length,
			currentLength: currentText.length,
			sharedPrefixLength: currentText.length,
			sharedSuffixLength: currentText.length,
			changedCharactersEstimate: 0,
			summary: `No textual changes detected. Content length remains ${currentText.length} characters.`,
		};
	}

	const sharedPrefixLength = getSharedPrefixLength(previousText, currentText);
	const sharedSuffixLength = getSharedSuffixLength(previousText, currentText, sharedPrefixLength);

	const previousChangedSectionLength = previousText.length - sharedPrefixLength - sharedSuffixLength;

	const currentChangedSectionLength = currentText.length - sharedPrefixLength - sharedSuffixLength;

	const changedCharactersEstimate = Math.max(0, previousChangedSectionLength) + Math.max(0, currentChangedSectionLength);

	return {
		changeStatus: 'changed',
		previousLength: previousText.length,
		currentLength: currentText.length,
		sharedPrefixLength,
		sharedSuffixLength,
		changedCharactersEstimate,
		summary: [
			'Content changed.',
			`Previous length: ${previousText.length} characters.`,
			`Current length: ${currentText.length} characters.`,
			`Shared prefix: ${sharedPrefixLength} characters.`,
			`Shared suffix: ${sharedSuffixLength} characters.`,
			`Estimated changed region size: ${changedCharactersEstimate} characters.`,
		].join(' '),
	};
}

function getSharedPrefixLength(a: string, b: string): number {
	const limit = Math.min(a.length, b.length);
	let i = 0;

	while (i < limit && a[i] === b[i]) {
		i += 1;
	}

	return i;
}

function getSharedSuffixLength(a: string, b: string, sharedPrefixLength: number): number {
	const maxA = a.length - sharedPrefixLength;
	const maxB = b.length - sharedPrefixLength;
	const limit = Math.min(maxA, maxB);

	let i = 0;

	while (i < limit && a[a.length - 1 - i] === b[b.length - 1 - i]) {
		i += 1;
	}

	return i;
}
