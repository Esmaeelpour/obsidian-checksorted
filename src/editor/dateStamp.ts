import { editorLivePreviewField } from "obsidian";
import { RangeSetBuilder } from "@codemirror/state";
import {
	Decoration,
	DecorationSet,
	EditorView,
	ViewPlugin,
	ViewUpdate,
	WidgetType,
} from "@codemirror/view";
import { stampRange } from "../engine/stamp";
import type CheckSortedPlugin from "../main";

// Widget that renders the date stamp as a replaced element so that no
// ancestor text-decoration (strikethrough) can paint through it.
class DateStampWidget extends WidgetType {
	constructor(private text: string) { super(); }

	toDOM(): HTMLElement {
		return createSpan({ cls: "checksorted-date", text: this.text });
	}

	eq(other: DateStampWidget): boolean {
		return this.text === other.text;
	}

	ignoreEvent(): boolean { return false; }
}

// Editor extension that replaces the "✅ <date>" stamp with a widget so the
// date is immune to strikethrough inherited from [x] task lines. Like other
// live preview rendering, it steps aside in Source mode and on the line being
// edited, so the date stays editable as plain text.
export function dateStampExtension(plugin: CheckSortedPlugin) {
	const checkedLine = /^\s*[-*+] \[[xX]\] /;

	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = this.build(view);
			}

			update(update: ViewUpdate) {
				const modeChanged =
					update.startState.field(editorLivePreviewField, false) !==
					update.state.field(editorLivePreviewField, false);
				if (update.docChanged || update.viewportChanged || update.selectionSet || modeChanged) {
					this.decorations = this.build(update.view);
				}
			}

			build(view: EditorView): DecorationSet {
				const builder = new RangeSetBuilder<Decoration>();
				if (!view.state.field(editorLivePreviewField, false)) return builder.finish();

				const doc = view.state.doc;
				const editingLines = new Set<number>();
				for (const range of view.state.selection.ranges) {
					for (let n = doc.lineAt(range.from).number; n <= doc.lineAt(range.to).number; n++) {
						editingLines.add(n);
					}
				}

				for (const { from, to } of view.visibleRanges) {
					let pos = from;
					while (pos <= to) {
						const line = view.state.doc.lineAt(pos);
						if (checkedLine.test(line.text) && !editingLines.has(line.number)) {
							// Only the stamp itself: a block id or a tag after it
							// stays as it is.
							const stampIdx = line.text.search(/ ✅ \S/);
							if (stampIdx !== -1) {
								const stampEnd = stampRange(line.text, stampIdx)?.to ?? line.text.length;
								const stampText = line.text.slice(stampIdx, stampEnd);
								builder.add(
									line.from + stampIdx,
									line.from + stampEnd,
									Decoration.replace({
										widget: new DateStampWidget(stampText),
									})
								);
							}
						}
						pos = line.to + 1;
					}
				}
				return builder.finish();
			}
		},
		{ decorations: (v) => v.decorations }
	);
}

// Reading view: wraps the date stamp of checked tasks in a span, so it is not
// struck through with the rest of the task.
export function renderDateStamps(el: HTMLElement): void {
	el.querySelectorAll("li.task-list-item.is-checked").forEach((li) => {
		const walker = li.doc.createTreeWalker(li, NodeFilter.SHOW_TEXT);
		const hits: { node: Text; idx: number }[] = [];
		let n: Text | null;
		while ((n = walker.nextNode() as Text | null)) {
			const text = n.textContent ?? "";
			// Only match the plugin-generated stamp: " ✅ <date>" at end of text
			const idx = text.search(/ ✅ \S/);
			if (idx !== -1) hits.push({ node: n, idx });
		}
		for (const { node, idx } of hits) {
			const text = node.textContent ?? "";
			const before = node.doc.createTextNode(text.slice(0, idx));
			const span = (node.doc.win as typeof window).createSpan({ cls: "checksorted-date", text: text.slice(idx) });
			node.parentNode!.replaceChild(span, node);
			span.parentNode!.insertBefore(before, span);
		}
	});
}
