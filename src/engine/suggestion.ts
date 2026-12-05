import { dropEmptyCompletedSection } from "./completedArea";
import type { SortContext } from "./context";
import { blockEnd, dedent, indentWidth, toDocLines } from "./lines";

// Applies an accepted autocomplete suggestion: rebuilds the line being typed
// with its own checkbox state and the chosen task text, then deletes the
// original occurrence. If the source item had a different state, this
// effectively changes its state to the typing line's. Returns the new note and
// the line the cursor belongs on, or null when there is nothing to do.
export function moveSuggestedTask(
	content: string,
	sourceLine: number,
	targetLine: number,
	text: string,
	ctx: SortContext
): { content: string; line: number } | null {
	const lines = content.split("\n");
	if (
		sourceLine < 0 ||
		sourceLine >= lines.length ||
		targetLine < 0 ||
		targetLine >= lines.length ||
		sourceLine === targetLine
	) {
		return null;
	}

	// m[0] is the "<indent>- [<state>] " prefix of the line being typed.
	const prefix = /^\s*[-*+] \[[ xX/]\] /.exec(lines[targetLine]);
	if (!prefix) return null;

	lines[targetLine] = `${prefix[0]}${text}`;

	// How many lines the source takes with it: just itself, or, when sub-tasks
	// are kept with their parent, also everything indented under it.
	let sourceEnd = sourceLine + 1;
	let targetEnd = targetLine + 1;
	if (ctx.settings.keepSubtasks) {
		const doc = toDocLines(lines.join("\n"));
		const sourceBlockEnd = blockEnd(doc, sourceLine);
		const targetBlockEnd = blockEnd(doc, targetLine);
		// Not when one of the two sits inside the other: there is no sensible
		// way to move a block into itself.
		const nested =
			(targetLine > sourceLine && targetLine < sourceBlockEnd) ||
			(sourceLine > targetLine && sourceLine < targetBlockEnd);
		if (!nested) {
			sourceEnd = sourceBlockEnd;
			targetEnd = targetBlockEnd;
		}
	}

	// The source's notes and sub-items, re-indented to sit under the target.
	const targetIndent = /^[ \t]*/.exec(lines[targetLine])?.[0] ?? "";
	const carried = dedent(
		toDocLines(lines.slice(sourceLine + 1, sourceEnd).join("\n")),
		indentWidth(lines[sourceLine])
	).map((line) => (line.text.trim() === "" ? "" : targetIndent + line.text));
	const hasCarried = sourceEnd > sourceLine + 1;

	// Work on the later position first so the earlier one keeps its index.
	if (sourceLine > targetLine) {
		lines.splice(sourceLine, sourceEnd - sourceLine);
		if (hasCarried) lines.splice(targetEnd, 0, ...carried);
	} else {
		if (hasCarried) lines.splice(targetEnd, 0, ...carried);
		lines.splice(sourceLine, sourceEnd - sourceLine);
	}

	// Removing lines above the target shifts the target up.
	const line = sourceLine < targetLine ? targetLine - (sourceEnd - sourceLine) : targetLine;

	// Pulling the source out may leave the completed area empty; if so, drop
	// its now-orphaned header. This only ever trims content below the target
	// line, so `line` stays valid.
	return { content: dropEmptyCompletedSection(lines.join("\n"), ctx), line };
}
