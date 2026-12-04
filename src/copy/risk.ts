// Checking pages before they are written into the vault (docs/features/copy-safety.md): what a
// copy holds that runs once it is a note, for one question per batch. Pure.

import { defuse, foundText, SCAN_LIMIT, type Found } from './safe.ts';

/** What a page holds that isn't safe once it is a note, and whether it was looked through to the end. */
export interface Risk {
	found: Found;
	/** Longer than `SCAN_LIMIT`: the rest wasn't looked through. */
	unchecked: boolean;
}

/** `text` looked through from the start, front matter too (Templater runs there), up to `limit`. */
export function riskOf(text: string, limit = SCAN_LIMIT): Risk {
	return { found: defuse(text.slice(0, limit)).found, unchecked: text.length > limit };
}

/** Whether to ask before writing it: it holds something that runs, or it wasn't all looked through. Web images alone ask nothing. */
export function runs({ found: f, unchecked }: Risk): boolean {
	return unchecked || f.scripts.size > 0 || f.inlineScripts > 0 || f.templater > 0 || f.active.length > 0;
}

/** What runs in it, a sentence each, for the question. */
export function runsText(r: Risk, limit = SCAN_LIMIT): string[] {
	const lines = foundText({ ...r.found, web: 0 });
	if (r.unchecked) lines.push(`Only the first ${limit.toLocaleString('en-US')} characters were checked: the rest may hold more.`);
	return lines;
}

/** A page about to be written, by its upstream path. */
export interface PageText {
	path: string;
	text: string;
}

/** A page that holds something that runs: its path, and what, a sentence each. */
export interface RiskyPage {
	path: string;
	lines: string[];
	/** It holds Templater commands, which run even in a code block. */
	templater: boolean;
}

/** What checking a batch found: the pages to ask about, and those with web images or embeds, for the notice. */
export interface Checked {
	risky: RiskyPage[];
	web: string[];
}

/** Checks each page once. */
export function checkPages(pages: readonly PageText[]): Checked {
	const risky: RiskyPage[] = [];
	const web: string[] = [];
	for (const { path, text } of pages) {
		const r = riskOf(text);
		if (runs(r)) risky.push({ path, lines: runsText(r), templater: r.found.templater > 0 });
		if (r.found.web) web.push(path);
	}
	return { risky, web };
}

/** The notice line naming pages that load from the web once opened; `null`: none. */
export function webText(paths: readonly string[]): string | null {
	if (!paths.length) return null;
	return `${paths.length === 1 ? `${paths[0]} loads` : `${paths.join(', ')} load`} images or embeds from the web when opened.`;
}
