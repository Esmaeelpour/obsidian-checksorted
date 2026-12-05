import { foldedRanges } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
	Decoration,
	DecorationSet,
	EditorView,
	ViewPlugin,
	ViewUpdate,
	WidgetType,
} from "@codemirror/view";
import { editorInfoField } from "obsidian";
import type CheckSortedPlugin from "../main";

// A clickable "×" rendered at the end of a checkbox line that deletes that line.
class DeleteTaskWidget extends WidgetType {
	// When set, the button stays visible on touch screens (which have no hover).
	constructor(private touchVisible: boolean) { super(); }

	toDOM(view: EditorView): HTMLElement {
		const btn = createSpan({
			cls: this.touchVisible ? "checksorted-delete-task checksorted-touch-visible" : "checksorted-delete-task",
			text: "×",
			attr: { "aria-label": "Delete task" },
		});
		btn.addEventListener("mousedown", (e) => {
			// Stop the editor from moving the cursor / starting a selection.
			e.preventDefault();
			e.stopPropagation();
			const pos = view.posAtDOM(btn);
			const line = view.state.doc.lineAt(pos);
			const isLast = line.to >= view.state.doc.length;
			// Remove the line and one adjacent newline so no blank gap remains.
			const from = isLast && line.from > 0 ? line.from - 1 : line.from;
			const to = isLast ? line.to : line.to + 1;
			view.dispatch({ changes: { from, to, insert: "" } });
		});
		return btn;
	}

	eq(other: DeleteTaskWidget): boolean {
		return this.touchVisible === other.touchVisible;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

// Editor extension that puts a DeleteTaskWidget at the end of every checkbox line.
export function deleteButtonExtension(plugin: CheckSortedPlugin) {
	const checkbox = /^\s*[-*+] \[[ xX/]\]\s/;

	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = this.build(view);
			}

			update(update: ViewUpdate) {
				const foldsChanged = foldedRanges(update.startState) !== foldedRanges(update.state);
				if (update.docChanged || update.viewportChanged || foldsChanged) {
					this.decorations = this.build(update.view);
				}
			}

			build(view: EditorView): DecorationSet {
				const builder = new RangeSetBuilder<Decoration>();
				if (!plugin.settings.showDeleteButton) return builder.finish();

				// No buttons in a note that has CheckSorted turned off.
				const doc = view.state.doc;
				const head = doc.line(1).text.trim() === "---" ? doc.sliceString(0, 20000) : "";
				const path = view.state.field(editorInfoField, false)?.file?.path;
				if (plugin.isOffNote(head, path)) return builder.finish();

				// No button for a line hidden in a folded section: it would show
				// next to the fold and delete a task the user cannot see.
				const folds = foldedRanges(view.state);
				const isHidden = (pos: number) => {
					let hidden = false;
					folds.between(pos, pos, (from, to) => {
						if (from < pos && pos <= to) hidden = true;
					});
					return hidden;
				};

				for (const { from, to } of view.visibleRanges) {
					let pos = from;
					while (pos <= to) {
						const line = view.state.doc.lineAt(pos);
						if (checkbox.test(line.text) && !isHidden(line.to)) {
							builder.add(
								line.to,
								line.to,
								Decoration.widget({
									widget: new DeleteTaskWidget(plugin.settings.touchDeleteButton),
									side: 1,
								})
							);
						}
						pos = line.to + 1;
					}
				}
				return builder.finish();
			}
		},
		{
			decorations: (v) => v.decorations,
		}
	);
}
