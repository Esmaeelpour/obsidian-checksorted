import { composeDoc, moveCompletedLines, returnUncheckedLines, splitDoc } from "./completedArea";
import type { SortContext } from "./context";
import { Segment, absorb, fromSegments, isDone, itemText, toSegments } from "./duplicates";
import { getHeaderRegex } from "./heading";
import { DocLine, DocResult } from "./lines";

// Sorting for notes with a profile (a shopping list): the usual return and move
// steps, plus keeping every item on the list only once.

export interface ListPassOptions {
	// Send unchecked items in the completed area back to the list.
	returnUnchecked: boolean;
	// Also discard empty checkboxes left in the completed area.
	cleanEmpty: boolean;
	// The line the cursor is on (-1 if there is no cursor). Text on it may
	// still be half typed, so that line is never compared or changed.
	cursorLine: number;
	// The line the cursor has just left, or null if it has not moved. An item
	// only counts as "just added" once the cursor has left it.
	justLeft: number | null;
	// False while text may still be changing under the user's hands
	// (autocomplete open, keyboard composition): duplicates are left alone.
	settle: boolean;
}

export interface ListPassResult extends DocResult {
	// Display text of items that were merged with an older copy on the list.
	merged: string[];
}

// Line numbers in `opts` refer to `doc` as passed in.
export function sortListLines(doc: DocLine[], ctx: SortContext, opts: ListPassOptions): ListPassResult | null {
	const oldHeader = splitDoc(doc, ctx).header?.src ?? -1;
	let lines = doc;
	let changed = false;
	const merged: string[] = [];

	if (opts.returnUnchecked) {
		const returned = returnUncheckedLines(lines, opts.cleanEmpty, ctx);
		if (returned) {
			lines = returned.lines;
			changed = true;
		}
	}

	if (opts.settle) {
		const settled = settleDuplicates(lines, ctx, opts);
		if (settled) {
			lines = settled.lines;
			merged.push(...settled.merged);
			changed = true;
		}
	}

	const moved = moveCompletedLines(lines, ctx);
	if (moved) {
		lines = moved.lines;
		changed = true;
	}

	if (!changed) return null;
	const headerRegex = getHeaderRegex(ctx);
	return { lines, oldHeader, newHeader: lines.findIndex((l) => headerRegex.test(l.text)), merged };
}

function touches(segment: Segment, line: number): boolean {
	return line >= 0 && segment.lines.some((l) => l.src === line);
}

// Resolves items that exist twice after the user added one:
// - an open item that is also in the completed area leaves the completed area;
// - an item just added that is already on the open list replaces the older one.
function settleDuplicates(
	doc: DocLine[],
	ctx: SortContext,
	opts: ListPassOptions
): { lines: DocLine[]; merged: string[] } | null {
	const { main, header, completed } = splitDoc(doc, ctx);
	let open = toSegments(main);
	let done = toSegments(completed);
	const merged: string[] = [];
	let changed = false;

	if (ctx.settings.mergeActiveDuplicates && opts.justLeft !== null && opts.justLeft !== opts.cursorLine) {
		const justLeft = opts.justLeft;
		const fresh = open.find((s) => s.key && !isDone(s) && s.lines[0].src === justLeft && justLeft >= 0);
		if (fresh) {
			const older = open.filter(
				(s) => s !== fresh && s.key === fresh.key && !isDone(s) && !touches(s, opts.cursorLine)
			);
			if (older.length > 0) {
				for (const copy of older) absorb(fresh, copy, false);
				open = open.filter((s) => !older.includes(s));
				merged.push(itemText(fresh.lines[0].text) ?? "");
				changed = true;
			}
		}
	}

	if (ctx.settings.dedupeCompleted) {
		for (const item of open) {
			if (!item.key || isDone(item) || touches(item, opts.cursorLine)) continue;
			const copies = done.filter((s) => s.key === item.key && isDone(s));
			if (copies.length === 0) continue;
			for (const copy of copies) absorb(item, copy, true);
			done = done.filter((s) => !copies.includes(s));
			changed = true;
		}
	}

	if (!changed) return null;
	return { lines: composeDoc(fromSegments(open), header, fromSegments(done), ctx).lines, merged };
}

// The "Remove duplicate items" command: one pass over the whole note. On the
// open list the first copy of each item stays; an open item wins over a
// completed one; in the completed area the first copy stays.
export function removeDuplicateLines(doc: DocLine[], ctx: SortContext): { result: DocResult; removed: number } {
	const { main, header, completed } = splitDoc(doc, ctx);
	let removed = 0;

	const openItems = new Map<string, Segment>();
	const open = toSegments(main).filter((segment) => {
		if (!segment.key || isDone(segment)) return true;
		const first = openItems.get(segment.key);
		if (!first) {
			openItems.set(segment.key, segment);
			return true;
		}
		absorb(first, segment, false);
		removed++;
		return false;
	});

	const doneItems = new Map<string, Segment>();
	const done = toSegments(completed).filter((segment) => {
		if (!segment.key || !isDone(segment)) return true;
		const openItem = openItems.get(segment.key);
		const first = doneItems.get(segment.key);
		if (!openItem && !first) {
			doneItems.set(segment.key, segment);
			return true;
		}
		if (openItem) absorb(openItem, segment, true);
		else if (first) absorb(first, segment, false);
		removed++;
		return false;
	});

	return { result: composeDoc(fromSegments(open), header, fromSegments(done), ctx), removed };
}
