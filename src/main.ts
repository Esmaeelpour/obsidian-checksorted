import {
	addIcon,
	Editor,
	EditorPosition,
	EditorSuggest,
	EditorSuggestContext,
	EditorSuggestTriggerInfo,
	MarkdownView,
	Notice,
	Plugin,
	TFile,
	editorLivePreviewField,
} from "obsidian";
import { RangeSetBuilder } from "@codemirror/state";
import {
	Decoration,
	DecorationSet,
	EditorView,
	ViewPlugin,
	ViewUpdate,
	WidgetType,
} from "@codemirror/view";
import { CheckSortedSettings, DEFAULT_SETTINGS, formatNow } from "./settings";
import { CheckSortedSettingTab } from "./settingsTab";

const RIBBON_ICON = `<g transform="scale(0.33333)">
  <defs>
    <mask id="checksorted-check-gap">
      <rect x="0" y="0" width="300" height="300" fill="white"></rect>
      <polyline points="90,200 140,245 250,110" fill="none" stroke="black" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"></polyline>
    </mask>
  </defs>
  <g mask="url(#checksorted-check-gap)">
    <line x1="150" y1="45" x2="150" y2="15" stroke="currentColor" stroke-width="10" stroke-linecap="round"></line>
    <circle cx="150" cy="15" r="10" fill="currentColor"></circle>
    <rect x="25" y="100" width="20" height="40" rx="5" fill="currentColor"></rect>
    <rect x="255" y="100" width="20" height="40" rx="5" fill="currentColor"></rect>
    <rect x="45" y="45" width="210" height="150" rx="15" fill="none" stroke="currentColor" stroke-width="12"></rect>
    <circle cx="105" cy="105" r="16" fill="currentColor"></circle>
    <circle cx="195" cy="105" r="16" fill="currentColor"></circle>
    <polyline points="115,155 135,165 165,165 185,155" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"></polyline>
  </g>
  <polyline points="90,200 140,245 250,110" fill="none" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"></polyline>
</g>`;

export default class CheckSortedPlugin extends Plugin {
	settings: CheckSortedSettings;
	ribbonIconEl: HTMLElement | null = null;
	statusBarEl: HTMLElement | null = null;

	private isProcessing = false;
	private lastCursorLine = -1;
	private lastCheckboxSnapshot = '';
	// Files whose checkbox was just toggled in Reading view, with the click time.
	private pendingReadingToggles = new Map<string, number>();

	// The task checkbox in an editor line (live preview) that a click landed on,
	// and the editor containing it. Checkboxes anywhere else — Reading view, the
	// Properties panel, Bases, other plugins — are left alone.
	private editorCheckboxAt(evt: MouseEvent): { cmLine: Element; editor: Editor; cm: EditorView } | null {
		const target = evt.target as HTMLElement | null;
		if (!target?.matches?.("input.task-list-item-checkbox")) return null;
		const cmLine = target.closest(".cm-line");
		if (!cmLine) return null;

		let found: { cmLine: Element; editor: Editor; cm: EditorView } | null = null;
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (found || !(view instanceof MarkdownView) || !view.containerEl.contains(cmLine)) return;
			// Obsidian exposes the underlying CodeMirror view on the editor.
			const cm = (view.editor as Editor & { cm?: EditorView }).cm;
			if (cm?.contentDOM.contains(cmLine)) found = { cmLine, editor: view.editor, cm };
		});
		return found;
	}

	private handleCheckboxMouseDown = (evt: MouseEvent) => {
		if (!(evt.ctrlKey || evt.metaKey)) return;

		const hit = this.editorCheckboxAt(evt);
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

	// Reading view toggles a checkbox by rewriting the file rather than through an
	// editor, so remember the file here and sort it once that write lands.
	private handleReadingViewClick = (evt: MouseEvent) => {
		if (!this.settings.autoMove || !this.settings.readingViewAutoMove || evt.ctrlKey || evt.metaKey) return;
		const target = evt.target as HTMLElement | null;
		if (!target?.matches?.(".markdown-preview-view input.task-list-item-checkbox")) return;

		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.getMode() === "preview" && view.file && view.containerEl.contains(target)) {
				this.pendingReadingToggles.set(view.file.path, Date.now());
			}
		});
	};

	// Swallow the click that follows a handled Ctrl/Cmd+mousedown so the
	// checkbox doesn't also toggle normally.
	private handleCheckboxClick = (evt: MouseEvent) => {
		if (!(evt.ctrlKey || evt.metaKey)) return;
		if (!this.editorCheckboxAt(evt)) return;
		evt.preventDefault();
		evt.stopPropagation();
	};

	async onload() {
		await this.loadSettings();
		addIcon("checksorted", RIBBON_ICON);
		this.updateRibbonIcon();

		this.addCommand({
			id: "move-completed-items",
			name: "Move completed items to completed area",
			editorCallback: (editor: Editor) => this.moveCompletedItems(editor),
		});

		this.addCommand({
			id: "restore-completed-items",
			name: "Restore all items from completed area",
			editorCallback: (editor: Editor) => this.restoreCompletedItems(editor),
		});

		this.addCommand({
			id: "clear-completed-area",
			name: "Clear completed area",
			editorCallback: (editor: Editor) => this.clearCompletedArea(editor),
		});

		this.addSettingTab(new CheckSortedSettingTab(this.app, this));
		this.registerEditorSuggest(new CheckboxSuggest(this));
		this.registerEditorExtension(deleteButtonExtension(this));
		this.registerEditorExtension(dateStampExtension(this));
		this.registerMarkdownPostProcessor((el) => {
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
		});
		this.updateStatusBar();
		this.setupAutoMove();

		// Listen in the main window, any popout windows already open, and any opened later.
		const docs = new Set<Document>([this.app.workspace.containerEl.doc]);
		this.app.workspace.iterateAllLeaves((leaf) => docs.add(leaf.view.containerEl.doc));
		docs.forEach((doc) => this.registerCheckboxListeners(doc));
		this.registerEvent(
			this.app.workspace.on("window-open", (win) => this.registerCheckboxListeners(win.doc))
		);
	}

	private registerCheckboxListeners(doc: Document): void {
		this.registerDomEvent(doc, "mousedown", this.handleCheckboxMouseDown, true);
		this.registerDomEvent(doc, "click", this.handleCheckboxClick, true);
		this.registerDomEvent(doc, "click", this.handleReadingViewClick);
	}

	updateRibbonIcon(): void {
		if (this.settings.showIcon && !this.ribbonIconEl) {
			this.ribbonIconEl = this.addRibbonIcon(
				"checksorted",
				"CheckSorted: move completed items",
				() => {
					const view =
						this.app.workspace.getActiveViewOfType(MarkdownView);
					if (view) {
						// Full sync: return unchecked items out of the completed
						// area, then move newly completed items into it.
						this.returnUncheckedItems(view.editor, true);
						this.moveCompletedItems(view.editor);
					} else {
						new Notice("No active Markdown file.");
					}
				}
			);
		} else if (!this.settings.showIcon && this.ribbonIconEl) {
			this.ribbonIconEl.remove();
			this.ribbonIconEl = null;
		}
	}

	updateStatusBar(): void {
		if (this.settings.showStatusBar && !this.statusBarEl) {
			this.statusBarEl = this.addStatusBarItem();
			this.statusBarEl.addClass("checksorted-status-bar");
			this.statusBarEl.setAttribute("aria-label", "Toggle CheckSorted auto-move");
			this.registerDomEvent(this.statusBarEl, "click", async () => {
				this.settings.autoMove = !this.settings.autoMove;
				await this.saveSettings();
				this.refreshStatusBar();
				this.resetAutoMoveTracking();
			});
			this.refreshStatusBar();
		} else if (!this.settings.showStatusBar && this.statusBarEl) {
			this.statusBarEl.remove();
			this.statusBarEl = null;
		}
	}

	// Start tracking from the active note's current cursor and checkboxes, so
	// that turning auto-move back on doesn't treat old edits as new changes.
	resetAutoMoveTracking(): void {
		const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
		this.lastCursorLine = editor ? editor.getCursor().line : -1;
		this.lastCheckboxSnapshot = editor ? this.getCheckboxSnapshot(editor.getValue()) : "";
	}

	refreshStatusBar(): void {
		if (!this.statusBarEl) return;
		this.statusBarEl.setText(
			this.settings.autoMove ? "CheckSorted ✓" : "CheckSorted ✗"
		);
	}

	private setupAutoMove(): void {
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (!(file instanceof TFile)) return;
				const clickedAt = this.pendingReadingToggles.get(file.path);
				if (clickedAt === undefined) return;
				this.pendingReadingToggles.delete(file.path);
				if (Date.now() - clickedAt > 5000 || !this.settings.autoMove || !this.settings.readingViewAutoMove) return;
				void this.sortFileAfterReadingToggle(file);
			})
		);

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				this.lastCursorLine = -1;
				this.lastCheckboxSnapshot = '';
			})
		);

		this.registerEvent(
			this.app.workspace.on("editor-change", () => {
				if (this.isProcessing) return;
				// Nothing to track while auto-move is off; resetAutoMoveTracking()
				// picks up the current state when it is switched back on.
				if (!this.settings.autoMove) return;

				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view) return;
				const editor = view.editor;
				const currentLine = editor.getCursor().line;
				const content = editor.getValue();

				const prevCursorLine = this.lastCursorLine;
				const lineChanged = prevCursorLine !== -1 && currentLine !== prevCursorLine;
				this.lastCursorLine = currentLine;

				const snapshot = this.getCheckboxSnapshot(content);
				const checkboxChanged = snapshot !== this.lastCheckboxSnapshot;
				this.lastCheckboxSnapshot = snapshot;

				// Detect cursor leaving the completed section for the main section
				const headerMatch = this.getHeaderRegex().exec(content);
				const headerLine = headerMatch
					? content.substring(0, headerMatch.index).split('\n').length - 1
					: -1;
				const exitedCompleted =
					lineChanged &&
					headerLine >= 0 &&
					prevCursorLine > headerLine &&
					currentLine <= headerLine;

				if (this.settings.sortMethod === "global") {
					if (exitedCompleted || checkboxChanged) {
						this.returnUncheckedItems(editor, exitedCompleted);
					}
					if (lineChanged || checkboxChanged) {
						this.moveCompletedItems(editor, true);
					}
				} else {
					if (checkboxChanged) {
						this.moveCompletedItems(editor, true);
					}
				}
			})
		);
	}

	private async sortFileAfterReadingToggle(file: TFile): Promise<void> {
		await this.app.vault.process(file, (data) => {
			const crlf = data.includes("\r\n");
			const content = crlf ? data.replace(/\r\n/g, "\n") : data;
			const sorted = this.autoSortContent(content);
			return crlf ? sorted.replace(/\n/g, "\r\n") : sorted;
		});
	}

	// The same pass auto-move runs in the editor, applied to a whole note.
	private autoSortContent(content: string): string {
		if (this.settings.sortMethod === "in-place") return this.sortItemsInPlaceContent(content);
		if (!this.settings.keepSubtasks) {
			const returned = this.legacyReturnContent(content, 0, false)?.content ?? content;
			return this.legacyMoveContent(returned, 0)?.content ?? returned;
		}
		let doc = toDocLines(content);
		doc = this.returnUncheckedLines(doc, false)?.lines ?? doc;
		doc = this.moveCompletedLines(doc)?.lines ?? doc;
		return fromDocLines(doc);
	}

	private getCheckboxSnapshot(content: string): string {
		return (content.match(/^[ \t]*[-*+] \[[xX /]\]/gm) ?? []).join('');
	}

	// cleanEmpty=true: also discard empty "- [ ] " continuation lines (called on exit from completed).
	// cleanEmpty=false: only return items with real content (called on checkbox toggle).
	private returnUncheckedItems(editor: Editor, cleanEmpty = false): void {
		if (this.isProcessing) return;
		if (!this.settings.keepSubtasks) {
			const legacy = this.legacyReturnContent(editor.getValue(), editor.getCursor().line, cleanEmpty);
			if (legacy) this.applyLegacy(editor, legacy);
			return;
		}
		const result = this.returnUncheckedLines(toDocLines(editor.getValue()), cleanEmpty);
		if (result) this.applyDocLines(editor, result);
	}

	// Sends every unchecked task in the completed area back to the main list,
	// together with its sub-tasks (reopened) and indented content.
	private returnUncheckedLines(doc: DocLine[], cleanEmpty: boolean): DocResult | null {
		const { main, header, completed } = this.splitDoc(doc);
		if (!header) return null;

		const kept: DocLine[] = [];
		const returned: DocLine[] = [];
		let changed = false;

		const walk = (lines: DocLine[], from: number, to: number): void => {
			for (let i = from; i < to; ) {
				const line = lines[i];
				const state = taskState(line.text);
				if (state === null && !/^[ \t]*(?:[-*+]|\d+[.)]) /.test(line.text)) {
					kept.push(line);
					i++;
					continue;
				}
				const end = Math.min(blockEnd(lines, i), to);
				if (state === " " || state === "/") {
					if (/^[ \t]*[-*+] \[.\] \S/.test(line.text)) {
						returned.push(...reopenBlock(dedent(lines.slice(i, end), indentWidth(line.text))));
						changed = true;
						i = end;
						continue;
					}
					if (cleanEmpty) {
						// Drop the empty checkbox Obsidian inserts on Enter; keep anything under it.
						changed = true;
						i++;
						continue;
					}
				}
				kept.push(line);
				walk(lines, i + 1, end);
				i = end;
			}
		};
		walk(completed, 0, completed.length);

		if (!changed) return null;
		return this.composeDoc([...trimTrailingBlank(main), ...returned], header, kept);
	}

	private getHeaderStr(): string {
		const level = +this.settings.completedAreaHierarchy;
		return `${"#".repeat(level)} ${this.settings.completedAreaName}`;
	}

	private getHeaderRegex(): RegExp {
		const hashes = escapeRegex(
			"#".repeat(+this.settings.completedAreaHierarchy)
		);
		const name = escapeRegex(this.settings.completedAreaName);
		return new RegExp(`^${hashes}\\s+${name}\\s*$`, "m");
	}

	// Splits a note at the completed-area heading.
	private splitDoc(lines: DocLine[]): { main: DocLine[]; header: DocLine | null; completed: DocLine[] } {
		const headerRegex = this.getHeaderRegex();
		const idx = lines.findIndex((l) => headerRegex.test(l.text));
		if (idx < 0) return { main: lines, header: null, completed: [] };
		return { main: lines.slice(0, idx), header: lines[idx], completed: lines.slice(idx + 1) };
	}

	// Joins the main list and the completed area back into a note; the heading is
	// dropped when the completed area is empty.
	private composeDoc(main: DocLine[], header: DocLine | null, completed: DocLine[]): DocResult {
		const oldHeader = header?.src ?? -1;
		const body = trimTrailingBlank(main);
		const done = trimBlankEdges(completed);
		if (done.length === 0) return { lines: body, oldHeader, newHeader: -1 };

		const heading = header ?? { text: this.getHeaderStr(), src: -1 };
		if (body.length === 0) return { lines: [heading, ...done], oldHeader, newHeader: 0 };
		return {
			lines: [...body, { text: "", src: -1 }, heading, ...done],
			oldHeader,
			newHeader: body.length + 1,
		};
	}

	private applyDocLines(editor: Editor, result: DocResult): void {
		const cursor = mapCursor(result.lines, editor.getCursor().line, result.oldHeader, result.newHeader);
		this.isProcessing = true;
		this.setValuePreservingScroll(editor, fromDocLines(result.lines), cursor);
		this.isProcessing = false;
	}

	moveCompletedItems(editor: Editor, silent = false): void {
		if (this.isProcessing) return;

		if (this.settings.sortMethod === "in-place") {
			this.sortItemsInPlace(editor, silent);
			return;
		}

		if (!this.settings.keepSubtasks) {
			const legacy = this.legacyMoveContent(editor.getValue(), editor.getCursor().line);
			if (!legacy) {
				if (!silent) new Notice("No completed items to move.");
				return;
			}
			this.applyLegacy(editor, legacy);
			return;
		}

		const result = this.moveCompletedLines(toDocLines(editor.getValue()));
		if (!result) {
			if (!silent) new Notice("No completed items to move.");
			return;
		}
		this.applyDocLines(editor, result);
	}

	// Moves every checked task in the main list into the completed area. A task
	// moves together with its indented content; checking a parent moves (and
	// completes) its whole sub-tree, while a checked sub-task under an open
	// parent moves on its own.
	private moveCompletedLines(doc: DocLine[]): DocResult | null {
		const { main, header, completed } = this.splitDoc(doc);

		const kept: DocLine[] = [];
		const moved: DocLine[] = [];
		for (let i = 0; i < main.length; ) {
			if (!CHECKED_TASK.test(main[i].text)) {
				kept.push(main[i]);
				i++;
				continue;
			}
			const end = blockEnd(main, i);
			const block = dedent(main.slice(i, end), indentWidth(main[i].text)).map((line, j) => {
				if (j === 0) {
					const stamp = this.settings.dateStamp && !/ ✅ \S/.test(line.text);
					return stamp ? { text: `${line.text} ✅ ${formatNow(this.settings.dateFormat)}`, src: line.src } : line;
				}
				const state = taskState(line.text);
				return state === " " || state === "/" ? { text: withTaskState(line.text, "x"), src: line.src } : line;
			});
			moved.push(...block);
			i = end;
		}
		if (moved.length === 0) return null;

		// Drop empty checkbox lines left in the main list and squeeze blank runs.
		const cleanMain = collapseBlankRuns(
			kept.map((line) => (/^[ \t]*[-*+] \[[xX ]\] [ \t]*$/.test(line.text) ? { text: "", src: line.src } : line))
		);
		const existing = trimBlankEdges(completed);
		const done = this.settings.sortOrder === "prepend" ? [...moved, ...existing] : [...existing, ...moved];
		return this.composeDoc(cleanMain, header, done);
	}

	private sortItemsInPlace(editor: Editor, silent = false): void {
		const content = editor.getValue();
		const cursor = editor.getCursor();

		// The cursor follows its line by tracking where each line ends up.
		const sorted = this.sortLinesInPlace(content);
		const finalContent = sorted.lines.join("\n");

		if (finalContent === content) {
			if (!silent) new Notice("List is already sorted.");
			return;
		}

		const newCursorLine = Math.max(0, sorted.src.indexOf(cursor.line));
		this.isProcessing = true;
		this.setValuePreservingScroll(editor, finalContent, newCursorLine);
		editor.setCursor({ line: newCursorLine, ch: cursor.ch });
		this.isProcessing = false;
	}

	private sortItemsInPlaceContent(content: string): string {
		return this.sortLinesInPlace(content).lines.join("\n");
	}

	// Sorts each list so completed items sink below open ones, keeping every item
	// with its children. Returns the new lines and, for each, its original index.
	private sortLinesInPlace(content: string): { lines: string[]; src: number[] } {
		const lines = content.split("\n");
		const outLines: string[] = [];
		const outSrc: number[] = [];
		const listItemRegex = /^([ \t]*)([-*+]|\d+\.) (?:\[([ xX/])\] )?(.*)$/;

		interface Node {
			indent: number;
			originalLine: string;
			state: number; // 0=unchecked/none, 1=half, 2=checked
			children: Node[];
			isContinuation: boolean;
			order: number;
		}

		let i = 0;
		while (i < lines.length) {
			if (listItemRegex.test(lines[i])) {
				const blockStart = i;
				const blockLines: string[] = [];
				while (i < lines.length) {
					const line = lines[i];
					if (line.trim() === "") {
						let nextNonEmpty = i + 1;
						while (nextNonEmpty < lines.length && lines[nextNonEmpty].trim() === "") nextNonEmpty++;
						if (nextNonEmpty < lines.length) {
							const nextLine = lines[nextNonEmpty];
							const match = listItemRegex.exec(nextLine);
							const isIndented = /^[ \t]+/.test(nextLine);
							if (match || isIndented) {
								blockLines.push(line);
								i++;
								continue;
							}
						}
						break;
					}
					const match = listItemRegex.exec(line);
					const isIndented = /^[ \t]+/.test(line);
					if (match || isIndented) {
						blockLines.push(line);
						i++;
					} else {
						break;
					}
				}

				const root: Node = { indent: -1, originalLine: "", state: 0, children: [], isContinuation: false, order: 0 };
				const stack: Node[] = [root];

				for (let j = 0; j < blockLines.length; j++) {
					let line = blockLines[j];
					const match = listItemRegex.exec(line);
					if (match) {
						const indent = match[1].length;
						const checkbox = match[3];
						let state = 0;
						if (checkbox === "/") state = 1;
						else if (checkbox === "x" || checkbox === "X") {
							state = 2;
							if (this.settings.dateStamp && !/ ✅ \S/.test(line)) {
								line = line + ` ✅ ${formatNow(this.settings.dateFormat)}`;
							}
						}

						const node: Node = {
							indent,
							originalLine: line,
							state,
							children: [],
							isContinuation: false,
							order: j
						};

						while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
							stack.pop();
						}

						stack[stack.length - 1].children.push(node);
						stack.push(node);
					} else {
						const node: Node = {
							indent: Infinity,
							originalLine: line,
							state: 0,
							children: [],
							isContinuation: true,
							order: j
						};
						stack[stack.length - 1].children.push(node);
					}
				}

				const sortNode = (node: Node) => {
					node.children.sort((a, b) => {
						if (a.isContinuation && !b.isContinuation) return -1;
						if (!a.isContinuation && b.isContinuation) return 1;
						if (a.state !== b.state) return a.state - b.state;
						return a.order - b.order;
					});
					for (const child of node.children) {
						sortNode(child);
					}
				};

				sortNode(root);

				const flatten = (node: Node) => {
					for (const child of node.children) {
						outLines.push(child.originalLine);
						outSrc.push(blockStart + child.order);
						flatten(child);
					}
				};
				flatten(root);
			} else {
				outLines.push(lines[i]);
				outSrc.push(i);
				i++;
			}
		}
		return { lines: outLines, src: outSrc };
	}

	// Called by CheckboxSuggest when an autocomplete suggestion is accepted.
	// Rebuilds the line being typed with its own checkbox state and the chosen
	// task text, then deletes the original occurrence. If the source item had a
	// different state, this effectively changes its state to the typing line's.
	applyCheckboxSuggestion(
		editor: Editor,
		sourceLine: number,
		targetLine: number,
		text: string
	): void {
		if (this.isProcessing) return;

		const lines = editor.getValue().split("\n");
		if (
			sourceLine < 0 ||
			sourceLine >= lines.length ||
			targetLine < 0 ||
			targetLine >= lines.length ||
			sourceLine === targetLine
		) {
			return;
		}

		// m[0] is the "<indent>- [<state>] " prefix of the line being typed.
		const prefix = /^\s*[-*+] \[[ xX/]\] /.exec(lines[targetLine]);
		if (!prefix) return;

		lines[targetLine] = `${prefix[0]}${text}`;
		lines.splice(sourceLine, 1);

		// Removing a line above the target shifts the target up by one.
		const finalLine = sourceLine < targetLine ? targetLine - 1 : targetLine;

		// Pulling the source out may leave the completed area empty; if so, drop
		// its now-orphaned header. This only ever trims content below the target
		// line, so finalLine stays valid.
		const newContent = this.dropEmptyCompletedSection(lines.join("\n"));

		this.isProcessing = true;
		this.setValuePreservingScroll(editor, newContent, finalLine);
		this.isProcessing = false;
	}

	// If the completed area has no content left under its header, remove the
	// header (and any trailing whitespace) so no empty section lingers.
	private dropEmptyCompletedSection(content: string): string {
		const match = this.getHeaderRegex().exec(content);
		if (!match) return content;

		const afterHeader = content.substring(match.index + match[0].length);
		if (afterHeader.trim() !== "") return content;

		return content.substring(0, match.index).trimEnd();
	}

	restoreCompletedItems(editor: Editor): void {
		if (this.settings.sortMethod === "in-place") {
			this.restoreCompletedItemsInPlace(editor);
			return;
		}
		if (!this.settings.keepSubtasks) {
			this.legacyRestoreCompletedItems(editor);
			return;
		}

		const { main, header, completed } = this.splitDoc(toDocLines(editor.getValue()));
		const count = completed.filter((l) => CHECKED_TASK.test(l.text)).length;

		if (count === 0) {
			new Notice("No completed items to restore.");
			return;
		}

		const restored = reopenBlock(trimBlankEdges(completed));
		this.applyDocLines(editor, this.composeDoc([...trimTrailingBlank(main), ...restored], header, []));

		new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
	}

	private restoreCompletedItemsInPlace(editor: Editor): void {
		const content = editor.getValue();
		const lines = content.split("\n");
		let count = 0;
		const lineRegex = /^([ \t]*[-*+] )\[[xX/]\] (.*)$/;
		for (let i = 0; i < lines.length; i++) {
			const match = lineRegex.exec(lines[i]);
			if (match) {
				const prefix = match[1];
				const rest = match[2].replace(/\s*✅.*$/, "");
				lines[i] = `${prefix}[ ] ${rest}`;
				count++;
			}
		}
		if (count === 0) {
			new Notice("No completed or half-completed items to restore.");
			return;
		}
		this.isProcessing = true;
		this.setValuePreservingScroll(editor, lines.join("\n"));
		this.isProcessing = false;
		new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
	}

	clearCompletedArea(editor: Editor): void {
		if (this.settings.sortMethod === "in-place") {
			this.clearCompletedItemsInPlace(editor);
			return;
		}
		if (!this.settings.keepSubtasks) {
			this.legacyClearCompletedArea(editor);
			return;
		}

		const { main, header, completed } = this.splitDoc(toDocLines(editor.getValue()));
		const count = completed.filter((l) => CHECKED_TASK.test(l.text)).length;

		if (count === 0) {
			new Notice("Completed area is already empty.");
			return;
		}

		this.applyDocLines(editor, this.composeDoc(main, header, []));

		new Notice(`Cleared ${count} item${count !== 1 ? "s" : ""}.`);
	}

	private clearCompletedItemsInPlace(editor: Editor): void {
		const content = editor.getValue();
		const lines = content.split("\n");
		const newLines: string[] = [];
		let count = 0;
		const checkedRegex = /^[ \t]*[-*+] \[[xX]\]/;
		for (let i = 0; i < lines.length; i++) {
			if (checkedRegex.test(lines[i])) {
				count++;
				const baseIndentMatch = /^[ \t]*/.exec(lines[i]);
				const baseIndent = baseIndentMatch ? baseIndentMatch[0].length : 0;
				while (i + 1 < lines.length) {
					const nextLine = lines[i + 1];
					if (nextLine.trim() === "") {
						let nextNonEmpty = i + 2;
						while (nextNonEmpty < lines.length && lines[nextNonEmpty].trim() === "") nextNonEmpty++;
						if (nextNonEmpty < lines.length && /^[ \t]+/.test(lines[nextNonEmpty])) {
							const nextIndent = /^[ \t]*/.exec(lines[nextNonEmpty])![0].length;
							if (nextIndent > baseIndent) {
								i = nextNonEmpty;
								continue;
							}
						}
						break;
					}
					const isListItem = /^[ \t]*[-*+]/.test(nextLine);
					const nextIndent = /^[ \t]*/.exec(nextLine)![0].length;
					if (!isListItem && nextIndent > baseIndent) {
						i++;
					} else {
						break;
					}
				}
			} else {
				newLines.push(lines[i]);
			}
		}
		if (count === 0) {
			new Notice("No completed items to clear.");
			return;
		}
		this.isProcessing = true;
		this.setValuePreservingScroll(editor, newLines.join("\n"));
		this.isProcessing = false;
		new Notice(`Cleared ${count} completed item${count !== 1 ? "s" : ""}.`);
	}

	// ---- 1.1.x behaviour, used while "Keep sub-tasks with their parent" is off ----
	// Each checked line moves on its own. Kept verbatim from 1.1.9 (apart from
	// working on text instead of the editor) so existing users see no change.

	private applyLegacy(editor: Editor, result: { content: string; cursorLine: number }): void {
		this.isProcessing = true;
		this.setValuePreservingScroll(editor, result.content, result.cursorLine);
		this.isProcessing = false;
	}

	private legacyReturnContent(
		content: string,
		preCursorLine: number,
		cleanEmpty: boolean
	): { content: string; cursorLine: number } | null {
		const headerRegex = this.getHeaderRegex();
		const match = headerRegex.exec(content);

		if (!match) return null;

		const main = content.substring(0, match.index).trimEnd();
		const rawAfterHeader = content.substring(match.index + match[0].length);
		const afterHeader = rawAfterHeader.trimStart();

		// With cleanEmpty, .* also catches empty "- [ ] " continuation lines.
		const uncheckedRegex = cleanEmpty
			? /^([ \t]*[-*+] \[[ /]\] .*)\r?\n?/gm
			: /^([ \t]*[-*+] \[[ /]\] .+)\r?\n?/gm;
		const uncheckedMatches = [...afterHeader.matchAll(uncheckedRegex)];

		if (uncheckedMatches.length === 0) return null;

		// Also strip any empty "- [ ] " continuation lines that Obsidian inserts when
		// Enter is pressed on an unchecked item. Otherwise a stray empty checkbox is left
		// behind in the completed section and renders with a bullet (● ☐).
		const cleanedSection = afterHeader
			.replace(uncheckedRegex, "")
			.replace(/^[ \t]*[-*+] \[[ /]\][ \t]*(\r?\n|$)/gm, "")
			.trimEnd();

		const hasContent = /^[ \t]*[-*+] \[[ /]\] \S/;
		const returnedItems = uncheckedMatches
			.filter((m) => hasContent.test(m[1]))
			.map((m) => m[1].replace(/\s*✅.*$/, ""));

		const newMain =
			returnedItems.length > 0
				? main
					? `${main}\n${returnedItems.join("\n")}`
					: returnedItems.join("\n")
				: main;
		const newContent = cleanedSection
			? `${newMain}\n\n${this.getHeaderStr()}\n${cleanedSection}`
			: newMain;

		// Cursor adjustment: start from pre-change cursor, subtract lines removed above it
		// (in completed), add lines inserted into main before it (returned items, only relevant
		// when cursor is already in completed and the section shifts down).
		const headerLine = content.substring(0, match.index).split("\n").length - 1;
		const cursorInCompleted = preCursorLine > headerLine;

		const leadingTrim = rawAfterHeader.length - afterHeader.length;
		const afterHeaderDocLine =
			content.substring(0, match.index + match[0].length + leadingTrim).split("\n").length - 1;

		// Use the same predicate as uncheckedRegex so we only count actually-removed lines.
		const removedPredicate = cleanEmpty
			? /^[ \t]*[-*+] \[[ /]\] /
			: /^[ \t]*[-*+] \[[ /]\] \S/;
		const removedAboveCursor = afterHeader
			.split("\n")
			.slice(0, Math.max(0, preCursorLine - afterHeaderDocLine))
			.filter((l) => removedPredicate.test(l)).length;

		const cursorLine = Math.max(
			0,
			preCursorLine - removedAboveCursor + (cursorInCompleted ? returnedItems.length : 0)
		);

		return { content: newContent, cursorLine };
	}

	private legacySplitContent(content: string): {
		main: string;
		completedItems: string[];
	} {
		const headerRegex = this.getHeaderRegex();
		const match = headerRegex.exec(content);

		if (!match) {
			return { main: content, completedItems: [] };
		}

		const main = content.substring(0, match.index).trimEnd();
		const afterHeader = content
			.substring(match.index + match[0].length)
			.trimStart();

		const itemRegex = /^(\s*[-*+] \[[xX]\] .+)$/gm;
		const completedItems = [...afterHeader.matchAll(itemRegex)].map(
			(m) => m[1]
		);

		return { main, completedItems };
	}

	private legacyMoveContent(content: string, cursorLine: number): { content: string; cursorLine: number } | null {
		const { main, completedItems: existing } = this.legacySplitContent(content);

		const completedRegex = /^([ \t]*[-*+] \[[xX]\] \S.*)\r?\n?/gm;
		const newItems = [...main.matchAll(completedRegex)].map((m) => m[1]);

		if (newItems.length === 0) return null;

		// Count [x] lines removed above the cursor so we can land on the right line
		const singleItemRegex = /^[ \t]*[-*+] \[[xX]\] \S.*/;
		const mainLines = main.split("\n");
		let removedAbove = 0;
		for (let i = 0; i < Math.min(cursorLine, mainLines.length); i++) {
			if (singleItemRegex.test(mainLines[i])) removedAbove++;
		}

		const stamped = newItems.map((item) => {
			if (this.settings.dateStamp && !/ ✅ \S/.test(item)) {
				return `${item} ✅ ${formatNow(this.settings.dateFormat)}`;
			}
			return item;
		});
		const allItems =
			this.settings.sortOrder === "prepend"
				? [...stamped, ...existing]
				: [...existing, ...stamped];

		const cleanMain = main
			.replace(completedRegex, "")
			.replace(/^[ \t]*[-*+] \[[xX ]\] [ \t]*$/gm, "")
			.replace(/\n{3,}/g, "\n\n")
			.trimEnd();

		const completedSection = `${this.getHeaderStr()}\n${allItems.join("\n")}`;
		const newContent = cleanMain
			? `${cleanMain}\n\n${completedSection}`
			: completedSection;

		return { content: newContent, cursorLine: Math.max(0, cursorLine - removedAbove) };
	}

	private legacyRestoreCompletedItems(editor: Editor): void {
		const content = editor.getValue();
		const { main, completedItems } = this.legacySplitContent(content);

		if (completedItems.length === 0) {
			new Notice("No completed items to restore.");
			return;
		}

		const restored = completedItems.map((item) =>
			item.replace(/\[[xX]\]/, "[ ]").replace(/\s*✅.*$/, "")
		);

		this.isProcessing = true;
		this.setValuePreservingScroll(editor, `${main}\n${restored.join("\n")}`.trim());
		this.isProcessing = false;

		new Notice(
			`Restored ${completedItems.length} item${
				completedItems.length !== 1 ? "s" : ""
			}.`
		);
	}

	private legacyClearCompletedArea(editor: Editor): void {
		const content = editor.getValue();
		const { main, completedItems } = this.legacySplitContent(content);

		if (completedItems.length === 0) {
			new Notice("Completed area is already empty.");
			return;
		}

		this.isProcessing = true;
		this.setValuePreservingScroll(editor, main.trimEnd());
		this.isProcessing = false;

		new Notice(
			`Cleared ${completedItems.length} item${
				completedItems.length !== 1 ? "s" : ""
			}.`
		);
	}

	private setValuePreservingScroll(
		editor: Editor,
		content: string,
		cursorLine?: number
	): void {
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
		this.lastCursorLine = line;
		this.lastCheckboxSnapshot = this.getCheckboxSnapshot(content);
		window.requestAnimationFrame(() => {
			editor.scrollTo(scroll.left, scroll.top);
		});
	}

	async loadSettings() {
		const stored = (await this.loadData()) as Partial<CheckSortedSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

function escapeRegex(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A document line tagged with its original line number (-1 for inserted lines),
// so the cursor can follow its line through a rearrangement.
interface DocLine {
	text: string;
	src: number;
}

const TASK_LINE = /^([ \t]*[-*+] \[)(.)(\].*)$/;
const CHECKED_TASK = /^[ \t]*[-*+] \[[xX]\] \S/;
const DATE_STAMP = /\s*✅.*$/;

function toDocLines(content: string): DocLine[] {
	return content.split("\n").map((text, src) => ({ text, src }));
}

function fromDocLines(lines: DocLine[]): string {
	return lines.map((l) => l.text).join("\n");
}

function isBlank(line: DocLine): boolean {
	return line.text.trim() === "";
}

function indentWidth(text: string): number {
	let width = 0;
	for (const ch of text) {
		if (ch === " ") width++;
		else if (ch === "\t") width += 4;
		else break;
	}
	return width;
}

function taskState(text: string): string | null {
	return TASK_LINE.exec(text)?.[2] ?? null;
}

function withTaskState(text: string, state: string): string {
	return text.replace(TASK_LINE, (_, before: string, _state: string, after: string) => before + state + after);
}

// End (exclusive) of the block starting at `start`: the line itself plus every
// following line indented deeper than it — sub-tasks, notes, links, images —
// including blank lines between them, but not trailing blank lines.
function blockEnd(lines: DocLine[], start: number): number {
	const base = indentWidth(lines[start].text);
	let last = start;
	for (let i = start + 1; i < lines.length; i++) {
		if (isBlank(lines[i])) continue;
		if (indentWidth(lines[i].text) <= base) break;
		last = i;
	}
	return last + 1;
}

// Removes `width` columns of leading indentation from every line.
function dedent(lines: DocLine[], width: number): DocLine[] {
	return lines.map((line) => {
		let i = 0;
		let removed = 0;
		while (i < line.text.length && removed < width) {
			const ch = line.text[i];
			if (ch === " ") removed++;
			else if (ch === "\t") removed += 4;
			else break;
			i++;
		}
		return { text: line.text.slice(i), src: line.src };
	});
}

// The minimal set of whole-line edits that turns `before` into `after`, as
// character offsets into `before` (all relative to the original text). Lines
// that stay the same are never touched, not even their line breaks, so folds
// and decorations around them survive. Uses Myers' diff, falling back to one
// replacement when the texts are very different.
function lineChanges(before: string, after: string): { from: number; to: number; text: string }[] {
	const a = before.split("\n");
	const b = after.split("\n");
	const starts = [0];
	for (const line of a) starts.push(starts[starts.length - 1] + line.length + 1);

	// Replace lines a[i0..i1) with b[j0..j1).
	const edit = (i0: number, i1: number, j0: number, j1: number) => {
		const lines = b.slice(j0, j1);
		if (i1 < a.length) return { from: starts[i0], to: starts[i1], text: lines.map((l) => `${l}\n`).join("") };
		// At the end of the note: hang the edit off the previous line's break, so
		// that line itself (often the edge of a fold) is left alone.
		if (i0 > 0) return { from: starts[i0] - 1, to: before.length, text: lines.map((l) => `\n${l}`).join("") };
		return { from: 0, to: before.length, text: lines.join("\n") };
	};

	// Common leading and trailing lines never need touching.
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head++;
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
	const x0 = a.slice(head, a.length - tail);
	const y0 = b.slice(head, b.length - tail);

	const n = x0.length;
	const m = y0.length;
	const max = n + m;
	const MAX_EDITS = 500;
	const whole = [edit(head, a.length - tail, head, b.length - tail)];
	if (n === 0 || m === 0) return whole;

	// Forward pass, keeping each round's furthest-reaching paths for backtracking.
	const trace: number[][] = [];
	let v = new Array<number>(2 * max + 2).fill(0);
	let found = false;
	for (let d = 0; d <= Math.min(max, MAX_EDITS) && !found; d++) {
		trace.push(v.slice());
		for (let k = -d; k <= d; k += 2) {
			let x = k === -d || (k !== d && v[k - 1 + max] < v[k + 1 + max]) ? v[k + 1 + max] : v[k - 1 + max] + 1;
			let y = x - k;
			while (x < n && y < m && x0[x] === y0[y]) { x++; y++; }
			v[k + max] = x;
			if (x >= n && y >= m) { found = true; break; }
		}
	}
	if (!found) return whole;

	// Walk back to mark which lines of `before` and `after` are kept.
	const keptA = new Array<boolean>(n).fill(false);
	const keptB = new Array<boolean>(m).fill(false);
	let x = n;
	let y = m;
	for (let d = trace.length - 1; d >= 0; d--) {
		v = trace[d];
		const k = x - y;
		const prevK = k === -d || (k !== d && v[k - 1 + max] < v[k + 1 + max]) ? k + 1 : k - 1;
		const prevX = v[prevK + max];
		const prevY = prevX - prevK;
		while (x > prevX && y > prevY) { keptA[--x] = true; keptB[--y] = true; }
		x = prevX;
		y = prevY;
	}

	// Group runs of removed/inserted lines into edits.
	const changes: { from: number; to: number; text: string }[] = [];
	let i = 0;
	let j = 0;
	while (i < n || j < m) {
		if (i < n && j < m && keptA[i] && keptB[j]) { i++; j++; continue; }
		const i0 = i;
		const j0 = j;
		while (i < n && !keptA[i]) i++;
		while (j < m && !keptB[j]) j++;
		const next = edit(head + i0, head + i, head + j0, head + j);
		const prev = changes[changes.length - 1];
		// An edit at the very end can start where the previous one stops (after an
		// empty line); merge them so no two edits share a position.
		if (prev && next.from <= prev.to) {
			prev.text += before.slice(prev.to, next.from) + next.text;
			prev.to = Math.max(prev.to, next.to);
		} else {
			changes.push(next);
		}
	}
	return changes;
}

interface DocResult {
	lines: DocLine[];
	oldHeader: number; // original line of the completed heading, -1 if there was none
	newHeader: number; // index of the heading in `lines`, -1 if it was dropped
}

function trimTrailingBlank(lines: DocLine[]): DocLine[] {
	let end = lines.length;
	while (end > 0 && isBlank(lines[end - 1])) end--;
	return lines.slice(0, end);
}

function trimBlankEdges(lines: DocLine[]): DocLine[] {
	let start = 0;
	let end = lines.length;
	while (start < end && isBlank(lines[start])) start++;
	while (end > start && isBlank(lines[end - 1])) end--;
	return lines.slice(start, end);
}

function collapseBlankRuns(lines: DocLine[]): DocLine[] {
	return lines.filter((line, i) => !(isBlank(line) && i > 0 && isBlank(lines[i - 1])));
}

// Unchecks every task in a block and strips completion date stamps.
function reopenBlock(lines: DocLine[]): DocLine[] {
	return lines.map((line) => {
		const state = taskState(line.text);
		if (state === null) return line;
		const text = state === "x" || state === "X" ? withTaskState(line.text, " ") : line.text;
		return { text: text.replace(DATE_STAMP, ""), src: line.src };
	});
}

// New line index for the cursor after a rearrangement. The cursor stays in its
// section (main list or completed area): it keeps its own line if that line
// stayed put, otherwise takes the next line that did, otherwise the closest
// line above. If its section is gone entirely, it follows its own line.
function mapCursor(lines: DocLine[], cursor: number, oldHeader: number, newHeader: number): number {
	const inMain = oldHeader < 0 || cursor < oldHeader;
	let best = -1;
	lines.forEach((line, i) => {
		if (line.src < cursor) return;
		const fromMain = oldHeader < 0 || line.src < oldHeader;
		const toMain = newHeader < 0 || i < newHeader;
		if (fromMain !== inMain || toMain !== inMain) return;
		if (best < 0 || line.src < lines[best].src) best = i;
	});
	if (best >= 0) return best;

	const own = lines.findIndex((l) => l.src === cursor);
	if (own >= 0) return own;

	lines.forEach((line, i) => {
		if (line.src >= 0 && line.src < cursor && (best < 0 || line.src > lines[best].src)) best = i;
	});
	return Math.max(0, best);
}

interface CheckboxSuggestion {
	text: string;
	checked: boolean;
	line: number;
}

// Autocomplete for checkbox tasks: while typing in a checkbox, suggest tasks
// from elsewhere in the note whose text starts with what you've typed. Accepting
// a suggestion moves that task onto the line being typed (see
// CheckSortedPlugin.applyCheckboxSuggestion).
class CheckboxSuggest extends EditorSuggest<CheckboxSuggestion> {
	private plugin: CheckSortedPlugin;

	constructor(plugin: CheckSortedPlugin) {
		super(plugin.app);
		this.plugin = plugin;
	}

	onTrigger(
		cursor: EditorPosition,
		editor: Editor
	): EditorSuggestTriggerInfo | null {
		if (!this.plugin.settings.autocomplete) return null;

		const line = editor.getLine(cursor.line);
		const prefix = /^\s*[-*+] \[[ xX/]\] /.exec(line);
		if (!prefix) return null;

		const textStart = prefix[0].length;
		if (cursor.ch < textStart) return null;

		const query = line.substring(textStart, cursor.ch);
		if (query.trim().length === 0) return null;

		return {
			start: { line: cursor.line, ch: textStart },
			end: cursor,
			query,
		};
	}

	getSuggestions(context: EditorSuggestContext): CheckboxSuggestion[] {
		const query = context.query.toLowerCase();
		const currentLine = context.start.line;
		const lines = context.editor.getValue().split("\n");
		const itemRegex = /^\s*[-*+] \[([ xX/])\] (.*)$/;

		const seen = new Set<string>();
		const results: CheckboxSuggestion[] = [];

		for (let i = 0; i < lines.length && results.length < 8; i++) {
			if (i === currentLine) continue;
			const m = itemRegex.exec(lines[i]);
			if (!m) continue;

			// Match on the task text only, ignoring any "✅ <date>" stamp.
			const text = m[2].replace(/\s*✅.*$/, "").trim();
			if (!text || !text.toLowerCase().startsWith(query)) continue;

			const checked = m[1] !== " " && m[1] !== "/";
			const key = `${checked ? "1" : "0"}:${text.toLowerCase()}`;
			if (seen.has(key)) continue;
			seen.add(key);

			results.push({ text, checked, line: i });
		}

		return results;
	}

	renderSuggestion(item: CheckboxSuggestion, el: HTMLElement): void {
		el.createSpan({
			cls: "checksorted-suggest-state",
			text: item.checked ? "☑" : "☐",
		});
		el.createSpan({ text: item.text });
	}

	selectSuggestion(item: CheckboxSuggestion): void {
		if (!this.context) return;
		this.plugin.applyCheckboxSuggestion(
			this.context.editor,
			item.line,
			this.context.start.line,
			item.text
		);
		this.close();
	}
}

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
function dateStampExtension(plugin: CheckSortedPlugin) {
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
							// Only match the plugin-generated stamp: " ✅ <date>" at end of line
							const stampIdx = line.text.search(/ ✅ \S/);
							if (stampIdx !== -1) {
								const stampText = line.text.slice(stampIdx);
								builder.add(
									line.from + stampIdx,
									line.to,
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

// Editor extension that puts a DeleteTaskWidget at the end of every checkbox line.
function deleteButtonExtension(plugin: CheckSortedPlugin) {
	const checkbox = /^\s*[-*+] \[[ xX/]\]\s/;

	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = this.build(view);
			}

			update(update: ViewUpdate) {
				if (update.docChanged || update.viewportChanged) {
					this.decorations = this.build(update.view);
				}
			}

			build(view: EditorView): DecorationSet {
				const builder = new RangeSetBuilder<Decoration>();
				if (!plugin.settings.showDeleteButton) return builder.finish();

				for (const { from, to } of view.visibleRanges) {
					let pos = from;
					while (pos <= to) {
						const line = view.state.doc.lineAt(pos);
						if (checkbox.test(line.text)) {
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
