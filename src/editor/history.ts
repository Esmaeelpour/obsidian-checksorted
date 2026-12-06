import type { Editor } from "obsidian";
import { StateField } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

// Remembers where the latest change to the note came from:
// - "history": an undo or a redo. A shopping list must not react to those: if
//   the user undoes a merge, sorting the note again right away would redo it.
// - "outside": Obsidian replaced the text because the file changed on disk
//   (sync, another app, another plugin writing the file). Auto-move must not
//   react to those: the device where the change was made has already sorted
//   it, and two devices re-sorting the same note invite sync conflicts.
// - "edit": anything done in this editor.
type ChangeOrigin = "history" | "outside" | "edit";

export const lastChangeOrigin = StateField.define<ChangeOrigin>({
	create: () => "edit",
	update: (value, tr) => {
		if (!tr.docChanged) return value;
		if (tr.isUserEvent("undo") || tr.isUserEvent("redo")) return "history";
		return tr.isUserEvent("set") ? "outside" : "edit";
	},
});

function originOf(editor: Editor | undefined): ChangeOrigin {
	// Obsidian exposes the underlying CodeMirror view on the editor. Another
	// plugin may fire the change event without one; that counts as an edit.
	const cm = editor ? (editor as Editor & { cm?: EditorView }).cm : undefined;
	return cm?.state.field(lastChangeOrigin, false) ?? "edit";
}

export function wasUndoOrRedo(editor: Editor | undefined): boolean {
	return originOf(editor) === "history";
}

export function cameFromOutside(editor: Editor | undefined): boolean {
	return originOf(editor) === "outside";
}
