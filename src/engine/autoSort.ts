import { moveCompletedLines, returnUncheckedLines } from "./completedArea";
import type { SortContext } from "./context";
import { sortLinesInPlace } from "./inPlace";
import { legacyMoveContent, legacyReturnContent } from "./legacy";
import { sortListLines } from "./list";
import { fromDocLines, toDocLines } from "./lines";

// The same pass auto-move runs in the editor, applied to a whole note.
export function sortNoteContent(content: string, ctx: SortContext): string {
	if (ctx.settings.profile === "off") return content;
	if (ctx.settings.sortMethod === "in-place") return sortLinesInPlace(content, ctx).lines.join("\n");
	if (!ctx.settings.keepSubtasks) {
		const returned = legacyReturnContent(content, 0, false, ctx)?.content ?? content;
		return legacyMoveContent(returned, 0, ctx)?.content ?? returned;
	}
	let doc = toDocLines(content);
	if (ctx.settings.profile === "shopping-list") {
		// No editor here, so no cursor and nothing half typed to protect.
		const sorted = sortListLines(doc, ctx, {
			returnUnchecked: true,
			cleanEmpty: false,
			cursorLine: -1,
			justLeft: null,
			settle: true,
		});
		return fromDocLines(sorted?.lines ?? doc);
	}
	doc = returnUncheckedLines(doc, false, ctx)?.lines ?? doc;
	doc = moveCompletedLines(doc, ctx)?.lines ?? doc;
	return fromDocLines(doc);
}

// The state of every checkbox in a note, in order. Auto-move compares two of
// these to tell whether a checkbox was ticked, unticked, added or removed.
export function checkboxSnapshot(content: string): string {
	return (content.match(/^[ \t]*[-*+] \[[xX /]\]/gm) ?? []).join("");
}
