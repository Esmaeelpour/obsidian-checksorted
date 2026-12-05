import { Editor, MarkdownView } from "obsidian";
import type { EditorView } from "@codemirror/view";
import type CheckSortedPlugin from "../main";
import { onEveryDocument } from "../windows";

interface CheckboxHit {
	cmLine: Element;
	editor: Editor;
	cm: EditorView;
}

// Ctrl/Cmd+click on a task checkbox in the editor toggles it between
// unchecked and half-checked ("[/]").
export function registerHalfCheck(plugin: CheckSortedPlugin): void {
	// Leave the click to Obsidian in a note that has CheckSorted turned off.
	const isOff = (editor: Editor): boolean => plugin.isOffFor(editor);

	// The task checkbox in an editor line (live preview) that a click landed on,
	// and the editor containing it. Checkboxes anywhere else (Reading view, the
	// Properties panel, Bases, other plugins) are left alone.
	const editorCheckboxAt = (evt: MouseEvent): CheckboxHit | null => {
		const target = evt.target as HTMLElement | null;
		if (!target?.matches?.("input.task-list-item-checkbox")) return null;
		const cmLine = target.closest(".cm-line");
		if (!cmLine) return null;

		let found: CheckboxHit | null = null;
		plugin.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (found || !(view instanceof MarkdownView) || !view.containerEl.contains(cmLine)) return;
			// Obsidian exposes the underlying CodeMirror view on the editor.
			const cm = (view.editor as Editor & { cm?: EditorView }).cm;
			if (cm?.contentDOM.contains(cmLine) && !isOff(view.editor)) found = { cmLine, editor: view.editor, cm };
		});
		return found;
	};

	const onMouseDown = (evt: MouseEvent) => {
		if (!(evt.ctrlKey || evt.metaKey)) return;

		const hit = editorCheckboxAt(evt);
		if (!hit) return;
		const { cmLine, editor, cm } = hit;

		evt.preventDefault();
		evt.stopPropagation();

		try {
			const pos = cm.posAtDOM(cmLine);
			const lineNum = editor.offsetToPos(pos).line;
			const lineText = editor.getLine(lineNum);

			const match = /^(\s*[-*+] )\[([ xX/])\] (.*)$/.exec(lineText);
			if (match) {
				const prefix = match[1];
				const state = match[2];
				const rest = match[3];

				const newState = state === "/" ? " " : "/";
				const newLineText = `${prefix}[${newState}] ${rest}`;
				editor.setLine(lineNum, newLineText);
			}
		} catch (e) {
			console.error("CheckSorted: Failed to handle Ctrl/Cmd+click on mousedown", e);
		}
	};

	// Swallow the click that follows a handled Ctrl/Cmd+mousedown so the
	// checkbox doesn't also toggle normally.
	const onClick = (evt: MouseEvent) => {
		if (!(evt.ctrlKey || evt.metaKey)) return;
		if (!editorCheckboxAt(evt)) return;
		evt.preventDefault();
		evt.stopPropagation();
	};

	onEveryDocument(plugin, (doc) => {
		plugin.registerDomEvent(doc, "mousedown", onMouseDown, true);
		plugin.registerDomEvent(doc, "click", onClick, true);
	});
}
