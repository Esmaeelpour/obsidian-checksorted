import { dropEmptyCompletedSection } from "./completedArea";
import type { SortContext } from "./context";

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
	lines.splice(sourceLine, 1);

	// Removing a line above the target shifts the target up by one.
	const line = sourceLine < targetLine ? targetLine - 1 : targetLine;

	// Pulling the source out may leave the completed area empty; if so, drop
	// its now-orphaned header. This only ever trims content below the target
	// line, so `line` stays valid.
	return { content: dropEmptyCompletedSection(lines.join("\n"), ctx), line };
}
