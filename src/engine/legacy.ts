import type { SortContext } from "./context";
import { getHeaderRegex, getHeaderStr } from "./heading";
import { addStamp, hasCompletionDate, removeCompletionDates, removeStamp } from "./stamp";

// 1.1.x behaviour, used while "Keep sub-tasks with their parent" is off: each
// checked line moves on its own. Kept as it was in 1.1.9 (apart from working on
// text instead of the editor) so existing users see no change. The comparison
// test in tests/legacy.test.cjs guards this file: do not "improve" it.
//
// Two things differ from 1.1.9 on purpose, because 1.1.9 lost text there:
// - Lines under the completed heading that are not checked tasks (notes,
//   cancelled tasks, other headings) are kept. 1.1.9 deleted them on the next
//   move and on "Restore all".
// - A date stamp is added and removed without touching what else is on the
//   line (see stamp.ts).

export function legacyReturnContent(
	content: string,
	preCursorLine: number,
	cleanEmpty: boolean,
	ctx: SortContext
): { content: string; cursorLine: number } | null {
	const headerRegex = getHeaderRegex(ctx);
	const match = headerRegex.exec(content);

	if (!match) return null;

	const main = content.substring(0, match.index).trimEnd();
	const rawAfterHeader = content.substring(match.index + match[0].length);
	const afterHeader = rawAfterHeader.trimStart();

	// With cleanEmpty, .* also catches empty "- [ ] " continuation lines.
	const uncheckedRegex = cleanEmpty
		? /^([ \t]*[-*+] \[[ /]\] .*)\r?\n?/gm
		: /^([ \t]*[-*+] \[[ /]\] .+)\r?\n?/gm;
	const uncheckedMatches = [...afterHeader.matchAll(uncheckedRegex)];

	if (uncheckedMatches.length === 0) return null;

	// Also strip any empty "- [ ] " continuation lines that Obsidian inserts when
	// Enter is pressed on an unchecked item. Otherwise a stray empty checkbox is left
	// behind in the completed section and renders with a bullet (● ☐).
	const cleanedSection = afterHeader
		.replace(uncheckedRegex, "")
		.replace(/^[ \t]*[-*+] \[[ /]\][ \t]*(\r?\n|$)/gm, "")
		.trimEnd();

	const hasContent = /^[ \t]*[-*+] \[[ /]\] \S/;
	const returnedItems = uncheckedMatches
		.filter((m) => hasContent.test(m[1]))
		.map((m) => removeStamp(m[1]));

	const newMain =
		returnedItems.length > 0
			? main
				? `${main}\n${returnedItems.join("\n")}`
				: returnedItems.join("\n")
			: main;
	const newContent = cleanedSection
		? `${newMain}\n\n${getHeaderStr(ctx)}\n${cleanedSection}`
		: newMain;

	// Cursor adjustment: start from pre-change cursor, subtract lines removed above it
	// (in completed), add lines inserted into main before it (returned items, only relevant
	// when cursor is already in completed and the section shifts down).
	const headerLine = content.substring(0, match.index).split("\n").length - 1;
	const cursorInCompleted = preCursorLine > headerLine;

	const leadingTrim = rawAfterHeader.length - afterHeader.length;
	const afterHeaderDocLine =
		content.substring(0, match.index + match[0].length + leadingTrim).split("\n").length - 1;

	// Use the same predicate as uncheckedRegex so we only count actually-removed lines.
	const removedPredicate = cleanEmpty
		? /^[ \t]*[-*+] \[[ /]\] /
		: /^[ \t]*[-*+] \[[ /]\] \S/;
	const removedAboveCursor = afterHeader
		.split("\n")
		.slice(0, Math.max(0, preCursorLine - afterHeaderDocLine))
		.filter((l) => removedPredicate.test(l)).length;

	const cursorLine = Math.max(
		0,
		preCursorLine - removedAboveCursor + (cursorInCompleted ? returnedItems.length : 0)
	);

	return { content: newContent, cursorLine };
}

const CHECKED_ITEM_LINE = /^\s*[-*+] \[[xX]\] .+$/;
// A line 1.1.9 dropped without anything being lost: blank, or a checkbox with
// no text.
const EMPTY_LINE = /^\s*(?:[-*+] \[.\]\s*)?$/;

// `kept` is everything under the completed heading, as written, when it holds
// more than checked tasks; null when it holds nothing else, which is the only
// case 1.1.9 handled without losing text.
function legacySplitContent(content: string, ctx: SortContext): {
	main: string;
	completedItems: string[];
	kept: string[] | null;
} {
	const headerRegex = getHeaderRegex(ctx);
	const match = headerRegex.exec(content);

	if (!match) {
		return { main: content, completedItems: [], kept: null };
	}

	const main = content.substring(0, match.index).trimEnd();
	const rawAfterHeader = content.substring(match.index + match[0].length);
	const afterHeader = rawAfterHeader.trimStart();

	const itemRegex = /^(\s*[-*+] \[[xX]\] .+)$/gm;
	const completedItems = [...afterHeader.matchAll(itemRegex)].map(
		(m) => m[1]
	);

	const sectionLines = rawAfterHeader.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd().split("\n");
	const hasOtherText = sectionLines.some((line) => !CHECKED_ITEM_LINE.test(line) && !EMPTY_LINE.test(line));

	return { main, completedItems, kept: hasOtherText ? sectionLines : null };
}

export function legacyMoveContent(content: string, cursorLine: number, ctx: SortContext): { content: string; cursorLine: number } | null {
	const { main, completedItems, kept } = legacySplitContent(content, ctx);
	// With other text under the heading, the whole section stays as written
	// and the new items go above or below it.
	const existing = kept ?? completedItems;

	const completedRegex = /^([ \t]*[-*+] \[[xX]\] \S.*)\r?\n?/gm;
	const newItems = [...main.matchAll(completedRegex)].map((m) => m[1]);

	if (newItems.length === 0) return null;

	// Count [x] lines removed above the cursor so we can land on the right line
	const singleItemRegex = /^[ \t]*[-*+] \[[xX]\] \S.*/;
	const mainLines = main.split("\n");
	let removedAbove = 0;
	for (let i = 0; i < Math.min(cursorLine, mainLines.length); i++) {
		if (singleItemRegex.test(mainLines[i])) removedAbove++;
	}

	const stamped = newItems.map((item) => {
		if (ctx.settings.removeOtherDates) return removeCompletionDates(item);
		if (ctx.settings.dateStamp && !hasCompletionDate(item)) {
			return addStamp(item, ctx.formatNow(ctx.settings.dateFormat));
		}
		return item;
	});
	const allItems =
		ctx.settings.sortOrder === "prepend"
			? [...stamped, ...existing]
			: [...existing, ...stamped];

	const cleanMain = main
		.replace(completedRegex, "")
		.replace(/^[ \t]*[-*+] \[[xX ]\] [ \t]*$/gm, "")
		.replace(/\n{3,}/g, "\n\n")
		.trimEnd();

	const completedSection = `${getHeaderStr(ctx)}\n${allItems.join("\n")}`;
	const newContent = cleanMain
		? `${cleanMain}\n\n${completedSection}`
		: completedSection;

	return { content: newContent, cursorLine: Math.max(0, cursorLine - removedAbove) };
}

export function legacyRestoreContent(content: string, ctx: SortContext): { content: string; count: number } {
	const { main, completedItems, kept } = legacySplitContent(content, ctx);
	const reopen = (item: string) => removeStamp(item.replace(/\[[xX]\]/, "[ ]"));
	// Other text under the heading comes back with the tasks, in its place.
	const restored = kept
		? kept.map((line) => (CHECKED_ITEM_LINE.test(line) ? reopen(line) : line))
		: completedItems.map(reopen);
	return { content: `${main}\n${restored.join("\n")}`.trim(), count: completedItems.length };
}

export function legacyClearContent(content: string, ctx: SortContext): { content: string; count: number } {
	const { main, completedItems } = legacySplitContent(content, ctx);
	return { content: main.trimEnd(), count: completedItems.length };
}
