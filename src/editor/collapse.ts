import type { Editor } from "obsidian";
import { foldEffect, foldable, foldedRanges } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import type { SortContext } from "../engine/context";
import { getHeaderRegex } from "../engine/heading";

// Keeps the completed area folded, using the editor's own folding: the same
// fold as clicking the arrow next to the heading, so Obsidian remembers it and
// shows it in Reading view too.
//
// Obsidian unfolds a section whenever an edit lands inside it, including the
// plugin's own, so the plugin folds it again after moving an item in.

export type FoldState = "none" | "open" | "folded";

function cmOf(editor: Editor): EditorView | null {
	// Obsidian exposes the underlying CodeMirror view on the editor.
	return (editor as Editor & { cm?: EditorView }).cm ?? null;
}

// The range Obsidian itself would fold for the completed heading, or null if
// there is no heading or it cannot be folded (for example when "Fold heading"
// is turned off in Obsidian's settings, which this respects).
function completedRange(cm: EditorView, ctx: SortContext): { from: number; to: number } | null {
	const headerRegex = getHeaderRegex(ctx);
	const doc = cm.state.doc;
	for (let n = 1; n <= doc.lines; n++) {
		const line = doc.line(n);
		if (headerRegex.test(line.text)) return foldable(cm.state, line.from, line.to);
	}
	return null;
}

function isFolded(cm: EditorView, range: { from: number; to: number }): boolean {
	let folded = false;
	foldedRanges(cm.state).between(range.from, range.from, (from) => {
		if (from === range.from) folded = true;
	});
	return folded;
}

// "none" when there is nothing to fold yet.
export function completedFoldState(editor: Editor, ctx: SortContext): FoldState {
	const cm = cmOf(editor);
	if (!cm) return "none";
	const range = completedRange(cm, ctx);
	if (!range) return "none";
	return isFolded(cm, range) ? "folded" : "open";
}

export function foldCompletedArea(editor: Editor, ctx: SortContext): void {
	const cm = cmOf(editor);
	if (!cm) return;
	const range = completedRange(cm, ctx);
	if (!range || isFolded(cm, range)) return;
	// Never fold over the cursor: the user is working in there.
	const head = cm.state.selection.main.head;
	if (head > range.from && head <= range.to) return;
	cm.dispatch({ effects: foldEffect.of(range) });
}
