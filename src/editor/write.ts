import type { Editor } from "obsidian";
import { lineChanges } from "../engine/diff";

// Makes the editor show `content` and returns the line the cursor ends up on.
// Scroll position is kept, and the cursor goes to `cursorLine` if given.
export function writeEditor(editor: Editor, content: string, cursorLine?: number): number {
	const scroll = editor.getScrollInfo();
	const before = editor.getValue();
	const oldCursor = editor.getCursor();
	const oldLineText = editor.getLine(oldCursor.line);

	// Rewrite only the lines that changed rather than the whole note, as one
	// undoable step, so folds and everything between the moved lines stay put.
	if (before !== content) {
		editor.transaction({
			changes: lineChanges(before, content).map((c) => ({
				from: editor.offsetToPos(c.from),
				to: editor.offsetToPos(c.to),
				text: c.text,
			})),
		});
	}

	const line = Math.min(
		cursorLine ?? editor.getCursor().line,
		editor.lineCount() - 1
	);
	// Keep the cursor's column while it is still on the same text; if its line
	// moved away, put it at the end of the line it lands on.
	const text = editor.getLine(line);
	const ch = text === oldLineText ? Math.min(oldCursor.ch, text.length) : text.length;
	editor.setCursor({ line, ch });
	window.requestAnimationFrame(() => {
		editor.scrollTo(scroll.left, scroll.top);
	});
	return line;
}
