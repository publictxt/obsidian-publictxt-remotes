// Checking pages before they are written into the vault, and asking once (docs/features/copy-safety.md):
// the Obsidian side of risk.ts.

import type { App } from 'obsidian';
import { askToCopy, type CopyVerb } from '../ui/copy-question.ts';
import { checkPages, type PageText } from './risk.ts';

/** What to write of a batch, once checked: pages left out, pages to wrap for review, and those that load from the web. */
export interface CopyPlan {
	skip: Set<string>;
	review: Set<string>;
	web: string[];
}

export interface CheckOptions {
	/** Already checked, where its alert was on screen (the Preview and Upstream views): nothing is asked. */
	checked?: boolean;
	/** **Fork for review** is offered. */
	review?: boolean;
	/** Previews a page; when given, the question offers it, and it cancels the batch. */
	preview?: (path: string) => void;
}

/**
 * Checks `pages` and, when any holds content that runs, asks once what to write. `null`: write
 * nothing, cancelled or previewing instead.
 */
export async function checkBeforeCopy(app: App, verb: CopyVerb, pages: readonly PageText[], o: CheckOptions = {}): Promise<CopyPlan | null> {
	const { risky, web } = checkPages(pages);
	const plan: CopyPlan = { skip: new Set(), review: new Set(), web };
	if (o.checked || !risky.length) return plan;
	const answer = await askToCopy(app, { verb, total: pages.length, risky, review: o.review === true, preview: o.preview !== undefined });
	if (!answer) return null;
	if (answer.to === 'preview') {
		o.preview?.(answer.path);
		return null;
	}
	const paths = risky.map((p) => p.path);
	if (answer.to === 'others') plan.skip = new Set(paths);
	else if (answer.to === 'review') plan.review = new Set(paths);
	return plan;
}
