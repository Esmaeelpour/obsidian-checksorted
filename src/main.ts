import { addIcon, Editor, MarkdownView, Notice, Plugin } from "obsidian";
import { formatNow } from "./dates";
import { dateStampExtension, renderDateStamps } from "./editor/dateStamp";
import { deleteButtonExtension } from "./editor/deleteButton";
import { registerHalfCheck } from "./editor/halfCheck";
import { writeEditor } from "./editor/write";
import { checkboxSnapshot, sortNoteContent } from "./engine/autoSort";
import { clearAllLines, moveCompletedLines, restoreAllLines, returnUncheckedLines } from "./engine/completedArea";
import type { SortContext } from "./engine/context";
import { getHeaderRegex } from "./engine/heading";
import { clearInPlaceContent, restoreInPlaceContent, sortLinesInPlace } from "./engine/inPlace";
import { legacyClearContent, legacyMoveContent, legacyRestoreContent, legacyReturnContent } from "./engine/legacy";
import { DocResult, fromDocLines, mapCursor, toDocLines } from "./engine/lines";
import { moveSuggestedTask } from "./engine/suggestion";
import { RIBBON_ICON } from "./icon";
import { registerReadingViewAutoMove } from "./readingView";
import { CheckSortedSettings, DEFAULT_SETTINGS } from "./settings";
import { CheckSortedSettingTab } from "./settingsTab";
import { CheckboxSuggest } from "./suggest";

// The plugin itself: registers everything with Obsidian and runs the commands
// on the editor. The sorting rules live in engine/, as plain text in, text out.
export default class CheckSortedPlugin extends Plugin {
	settings: CheckSortedSettings;
	ribbonIconEl: HTMLElement | null = null;
	statusBarEl: HTMLElement | null = null;

	// True while the plugin is editing a note, so its own edits are not taken
	// for the user's.
	private isProcessing = false;
	// Where the cursor and the checkboxes were after the last edit; auto-move
	// compares against these to see what the user just did.
	private lastCursorLine = -1;
	private lastCheckboxSnapshot = "";

	// What the sorting engine works with: the settings in effect and the date.
	private get ctx(): SortContext {
		return { settings: this.settings, formatNow };
	}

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
		this.registerMarkdownPostProcessor((el) => renderDateStamps(el));
		this.updateStatusBar();
		this.setupAutoMove();
		registerReadingViewAutoMove(this);
		registerHalfCheck(this);
	}

	// ---- Ribbon icon and status bar ----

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

	refreshStatusBar(): void {
		if (!this.statusBarEl) return;
		this.statusBarEl.setText(
			this.settings.autoMove ? "CheckSorted ✓" : "CheckSorted ✗"
		);
	}

	// ---- Auto-move in the editor ----

	// Start tracking from the active note's current cursor and checkboxes, so
	// that turning auto-move back on doesn't treat old edits as new changes.
	resetAutoMoveTracking(): void {
		const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
		this.lastCursorLine = editor ? editor.getCursor().line : -1;
		this.lastCheckboxSnapshot = editor ? checkboxSnapshot(editor.getValue()) : "";
	}

	private setupAutoMove(): void {
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				this.lastCursorLine = -1;
				this.lastCheckboxSnapshot = "";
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

				const snapshot = checkboxSnapshot(content);
				const checkboxChanged = snapshot !== this.lastCheckboxSnapshot;
				this.lastCheckboxSnapshot = snapshot;

				// Detect cursor leaving the completed section for the main section
				const headerMatch = getHeaderRegex(this.ctx).exec(content);
				const headerLine = headerMatch
					? content.substring(0, headerMatch.index).split("\n").length - 1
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

	// The same pass auto-move runs in the editor, applied to a whole note.
	// Used for Reading view, where there is no editor to work through.
	autoSortContent(content: string): string {
		return sortNoteContent(content, this.ctx);
	}

	// ---- Commands ----
	// Each sort method has its own rules in engine/: "in-place", the 1.1.x rules
	// (legacy), and the rules that keep sub-tasks with their parent.

	moveCompletedItems(editor: Editor, silent = false): void {
		if (this.isProcessing) return;

		if (this.settings.sortMethod === "in-place") {
			this.sortItemsInPlace(editor, silent);
			return;
		}

		if (!this.settings.keepSubtasks) {
			const legacy = legacyMoveContent(editor.getValue(), editor.getCursor().line, this.ctx);
			if (!legacy) {
				if (!silent) new Notice("No completed items to move.");
				return;
			}
			this.write(editor, legacy.content, legacy.cursorLine);
			return;
		}

		const result = moveCompletedLines(toDocLines(editor.getValue()), this.ctx);
		if (!result) {
			if (!silent) new Notice("No completed items to move.");
			return;
		}
		this.applyDocLines(editor, result);
	}

	// cleanEmpty=true: also discard empty "- [ ] " continuation lines (called on exit from completed).
	// cleanEmpty=false: only return items with real content (called on checkbox toggle).
	private returnUncheckedItems(editor: Editor, cleanEmpty = false): void {
		if (this.isProcessing) return;
		if (!this.settings.keepSubtasks) {
			const legacy = legacyReturnContent(editor.getValue(), editor.getCursor().line, cleanEmpty, this.ctx);
			if (legacy) this.write(editor, legacy.content, legacy.cursorLine);
			return;
		}
		const result = returnUncheckedLines(toDocLines(editor.getValue()), cleanEmpty, this.ctx);
		if (result) this.applyDocLines(editor, result);
	}

	private sortItemsInPlace(editor: Editor, silent = false): void {
		const content = editor.getValue();
		const cursor = editor.getCursor();

		// The cursor follows its line by tracking where each line ends up.
		const sorted = sortLinesInPlace(content, this.ctx);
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

	restoreCompletedItems(editor: Editor): void {
		if (this.settings.sortMethod === "in-place") {
			const { content, count } = restoreInPlaceContent(editor.getValue());
			if (count === 0) {
				new Notice("No completed or half-completed items to restore.");
				return;
			}
			this.write(editor, content);
			new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
			return;
		}

		if (!this.settings.keepSubtasks) {
			const { content, count } = legacyRestoreContent(editor.getValue(), this.ctx);
			if (count === 0) {
				new Notice("No completed items to restore.");
				return;
			}
			this.write(editor, content);
			new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
			return;
		}

		const { result, count } = restoreAllLines(toDocLines(editor.getValue()), this.ctx);
		if (count === 0) {
			new Notice("No completed items to restore.");
			return;
		}
		this.applyDocLines(editor, result);
		new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
	}

	clearCompletedArea(editor: Editor): void {
		if (this.settings.sortMethod === "in-place") {
			const { content, count } = clearInPlaceContent(editor.getValue());
			if (count === 0) {
				new Notice("No completed items to clear.");
				return;
			}
			this.write(editor, content);
			new Notice(`Cleared ${count} completed item${count !== 1 ? "s" : ""}.`);
			return;
		}

		if (!this.settings.keepSubtasks) {
			const { content, count } = legacyClearContent(editor.getValue(), this.ctx);
			if (count === 0) {
				new Notice("Completed area is already empty.");
				return;
			}
			this.write(editor, content);
			new Notice(`Cleared ${count} item${count !== 1 ? "s" : ""}.`);
			return;
		}

		const { result, count } = clearAllLines(toDocLines(editor.getValue()), this.ctx);
		if (count === 0) {
			new Notice("Completed area is already empty.");
			return;
		}
		this.applyDocLines(editor, result);
		new Notice(`Cleared ${count} item${count !== 1 ? "s" : ""}.`);
	}

	// Called by CheckboxSuggest when an autocomplete suggestion is accepted.
	applyCheckboxSuggestion(
		editor: Editor,
		sourceLine: number,
		targetLine: number,
		text: string
	): void {
		if (this.isProcessing) return;
		const result = moveSuggestedTask(editor.getValue(), sourceLine, targetLine, text, this.ctx);
		if (result) this.write(editor, result.content, result.line);
	}

	// ---- Writing to the editor ----

	private applyDocLines(editor: Editor, result: DocResult): void {
		const cursor = mapCursor(result.lines, editor.getCursor().line, result.oldHeader, result.newHeader);
		this.write(editor, fromDocLines(result.lines), cursor);
	}

	private write(editor: Editor, content: string, cursorLine?: number): void {
		this.isProcessing = true;
		this.setValuePreservingScroll(editor, content, cursorLine);
		this.isProcessing = false;
	}

	private setValuePreservingScroll(editor: Editor, content: string, cursorLine?: number): void {
		this.lastCursorLine = writeEditor(editor, content, cursorLine);
		this.lastCheckboxSnapshot = checkboxSnapshot(content);
	}

	// ---- Settings ----

	async loadSettings() {
		const stored = (await this.loadData()) as Partial<CheckSortedSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
