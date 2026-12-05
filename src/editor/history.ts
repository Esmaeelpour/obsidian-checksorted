import type { Editor } from "obsidian";
import { StateField } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

// Remembers whether the latest change to the note was an undo or a redo.
// A shopping list must not react to those: if the user undoes a merge, sorting
// the note again right away would just redo it.
export const lastChangeWasHistory = StateField.define<boolean>({
	create: () => false,
	update: (value, tr) => (tr.docChanged ? tr.isUserEvent("undo") || tr.isUserEvent("redo") : value),
});

export function wasUndoOrRedo(editor: Editor): boolean {
	// Obsidian exposes the underlying CodeMirror view on the editor.
	const cm = (editor as Editor & { cm?: EditorView }).cm;
	return cm?.state.field(lastChangeWasHistory, false) ?? false;
}
