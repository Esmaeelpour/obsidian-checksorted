import {
	addIcon,
	Editor,
	editorInfoField,
	MarkdownView,
	normalizePath,
	Notice,
	Plugin,
	TAbstractFile,
	TFile,
	TFolder,
} from "obsidian";
import type { EditorView } from "@codemirror/view";
import { formatNow } from "./dates";
import { completedFoldState, foldCompletedArea } from "./editor/collapse";
import { dateStampExtension, renderDateStamps } from "./editor/dateStamp";
import { deleteButtonExtension } from "./editor/deleteButton";
import { registerHalfCheck } from "./editor/halfCheck";
import { cameFromOutside, lastChangeOrigin, wasUndoOrRedo } from "./editor/history";
import { writeEditor } from "./editor/write";
import { checkboxSnapshot, sortNoteContent } from "./engine/autoSort";
import { clearAllLines, moveCompletedLines, restoreAllLines, returnUncheckedLines } from "./engine/completedArea";
import type { SortContext } from "./engine/context";
import { getHeaderRegex } from "./engine/heading";
import { clearInPlaceContent, restoreInPlaceContent, sortLinesInPlace } from "./engine/inPlace";
import { legacyClearContent, legacyMoveContent, legacyRestoreContent, legacyReturnContent } from "./engine/legacy";
import { DocResult, fromDocLines, mapCursor, toDocLines } from "./engine/lines";
import { ListPassOptions, removeDuplicateLines, sortListLines } from "./engine/list";
import { moveSuggestedTask } from "./engine/suggestion";
import { RIBBON_ICON } from "./icon";
import {
	effectiveSettings,
	ownedByOtherPlugin,
	PROFILE_OFF,
	PROFILE_PROPERTY,
	closestRule,
	rulesTurnOff,
	noteSwitchFromProperties,
	propertiesOwnedByOtherPlugin,
	readNoteSwitch,
	resolveProfile,
	VAULT_ROOT,
	SHOPPING_LIST,
} from "./profile";
import { registerReadingViewAutoMove } from "./readingView";
import { CheckSortedSettings, DEFAULT_SETTINGS, EffectiveSettings } from "./settings";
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

	private suggest: CheckboxSuggest;
	private settingTab: CheckSortedSettingTab;

	// What the sorting engine works with for a note: the settings in effect for
	// it (the global ones, plus its profile if it has one) and the date.
	// `path` is the note's path, for the folder rules; without it only the
	// note's own properties count.
	private ctxFor(content: string, path?: string): SortContext {
		const profile = resolveProfile(readNoteSwitch(content), path, this.settings);
		return { settings: effectiveSettings(this.settings, profile, path), formatNow };
	}

	private ctxOf(editor: Editor): SortContext {
		return this.ctxFor(editor.getValue(), this.fileOf(editor)?.path);
	}

	// The file an editor is showing, if any.
	private fileOf(editor: Editor): TFile | null {
		const cm = (editor as Editor & { cm?: EditorView }).cm;
		return cm?.state.field(editorInfoField, false)?.file ?? null;
	}

	// The same settings for a file that is not open in an editor, from the
	// properties Obsidian has indexed for it.
	settingsForFile(file: TFile): EffectiveSettings {
		const properties: Record<string, unknown> | undefined = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const profile = resolveProfile(noteSwitchFromProperties(properties), file.path, this.settings);
		return effectiveSettings(this.settings, profile, file.path);
	}

	// Whether CheckSorted is turned off for a note: by its own property, by a
	// folder rule, or because it is another plugin's data. `head` is the start
	// of the note's text, enough to hold its properties ("" if it has none).
	isOffNote(head: string, path: string | undefined): boolean {
		return resolveProfile(readNoteSwitch(head), path, this.settings) === PROFILE_OFF;
	}

	// The same for the note in an editor. Cheap for notes without properties,
	// so it can run on every keystroke.
	isOffFor(editor: Editor): boolean {
		const head = editor.getLine(0).trim() === "---" ? editor.getValue() : "";
		return this.isOffNote(head, this.fileOf(editor)?.path);
	}

	// The same for a command the user ran: says why nothing happened.
	private refuseIfOff(ctx: SortContext, silent = false): boolean {
		if (ctx.settings.profile !== PROFILE_OFF) return false;
		if (!silent) new Notice("CheckSorted is turned off for this note.");
		return true;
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

		this.addCommand({
			id: "toggle-shopping-list",
			name: "Toggle shopping list for current note",
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file) return false;
				if (!checking) void this.toggleShoppingList(view);
				return true;
			},
		});

		this.addCommand({
			id: "toggle-note",
			name: "Turn on or off for current note",
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
				if (!file) return false;
				if (!checking) void this.toggleNote(file);
				return true;
			},
		});

		this.addCommand({
			id: "create-shopping-list",
			name: "Create shopping list",
			callback: () => void this.createShoppingList(),
		});

		this.addCommand({
			id: "remove-duplicate-items",
			name: "Remove duplicate items",
			editorCallback: (editor: Editor) => this.removeDuplicateItems(editor),
		});

		this.settingTab = new CheckSortedSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		this.suggest = new CheckboxSuggest(this);
		this.registerEditorSuggest(this.suggest);
		this.registerEditorExtension(deleteButtonExtension(this));
		this.registerEditorExtension(dateStampExtension(this));
		this.registerEditorExtension(lastChangeOrigin);
		this.registerMarkdownPostProcessor((el) => renderDateStamps(el));
		this.updateStatusBar();
		this.setupAutoMove();
		registerReadingViewAutoMove(this);
		registerHalfCheck(this);

		// Right-click a note or a folder to turn CheckSorted on or off there.
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (file instanceof TFolder) {
					const off = this.folderRuleIsOff(file);
					menu.addItem((item) =>
						item
							.setTitle(off ? "Turn CheckSorted on in this folder" : "Turn CheckSorted off in this folder")
							.setIcon("checksorted")
							.onClick(() => void this.toggleFolder(file))
					);
				} else if (file instanceof TFile && file.extension === "md") {
					// Nothing to offer for another plugin's note: it is always off.
					const properties: Record<string, unknown> | undefined =
						this.app.metadataCache.getFileCache(file)?.frontmatter;
					if (propertiesOwnedByOtherPlugin(properties)) return;
					const off = this.settingsForFile(file).profile === PROFILE_OFF;
					menu.addItem((item) =>
						item
							.setTitle(off ? "Turn CheckSorted on for this note" : "Turn CheckSorted off for this note")
							.setIcon("checksorted")
							.onClick(() => void this.toggleNote(file))
					);
				}
			})
		);

		// Keep the rules pointing at the right folders and notes.
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => void this.ruleTargetMoved(file, oldPath)));
		this.registerEvent(this.app.vault.on("delete", (file) => void this.ruleTargetMoved(file, file.path, true)));

		// A shopping list opens with its completed area folded.
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.collapseList(this.app.workspace.getActiveViewOfType(MarkdownView));
			})
		);
		this.app.workspace.onLayoutReady(() => {
			this.app.workspace.iterateAllLeaves((leaf) => {
				if (leaf.view instanceof MarkdownView) this.collapseList(leaf.view);
			});
		});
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
			this.app.workspace.on("editor-change", (changed) => {
				if (this.isProcessing) return;
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view) return;
				const editor = view.editor;
				// The file changed on disk and Obsidian reloaded it: leave the
				// note as it arrived, and start tracking from there.
				if (cameFromOutside(changed)) {
					if (changed === editor) this.resetAutoMoveTracking();
					return;
				}
				// Nothing to track while auto-move is off; resetAutoMoveTracking()
				// picks up the current state when it is switched back on. Only a
				// note with a profile can still sort itself then: one with properties
				// at the top, or any note once shopping lists are listed in the
				// settings. Checking that first keeps typing free of any work.
				const mayHaveProfile = editor.getLine(0).trim() === "---" || this.settings.shoppingLists.length > 0;
				if (!this.settings.autoMove && !mayHaveProfile) return;

				const content = editor.getValue();
				const ctx = this.ctxFor(content, view.file?.path);
				if (!ctx.settings.autoMove) return;
				const currentLine = editor.getCursor().line;

				const prevCursorLine = this.lastCursorLine;
				const lineChanged = prevCursorLine !== -1 && currentLine !== prevCursorLine;
				this.lastCursorLine = currentLine;

				const snapshot = checkboxSnapshot(content);
				const checkboxChanged = snapshot !== this.lastCheckboxSnapshot;
				this.lastCheckboxSnapshot = snapshot;

				// Detect cursor leaving the completed section for the main section
				const headerMatch = getHeaderRegex(ctx).exec(content);
				const headerLine = headerMatch
					? content.substring(0, headerMatch.index).split("\n").length - 1
					: -1;
				const exitedCompleted =
					lineChanged &&
					headerLine >= 0 &&
					prevCursorLine > headerLine &&
					currentLine <= headerLine;

				if (ctx.settings.profile === SHOPPING_LIST) {
					// Leave an undo or redo as the user made it.
					if (wasUndoOrRedo(editor)) return;
					if (exitedCompleted || lineChanged || checkboxChanged) {
						this.runListPass(editor, ctx, {
							returnUnchecked: exitedCompleted || checkboxChanged,
							cleanEmpty: exitedCompleted,
							justLeft: lineChanged ? prevCursorLine : null,
							settle: !this.isTextInFlux(editor),
						});
					}
					return;
				}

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
	autoSortContent(content: string, path?: string): string {
		return sortNoteContent(content, this.ctxFor(content, path));
	}

	// ---- Commands ----
	// Each sort method has its own rules in engine/: "in-place", the 1.1.x rules
	// (legacy), and the rules that keep sub-tasks with their parent.

	moveCompletedItems(editor: Editor, silent = false): void {
		if (this.isProcessing) return;
		const ctx = this.ctxOf(editor);
		if (this.refuseIfOff(ctx, silent)) return;

		if (ctx.settings.profile === SHOPPING_LIST) {
			const changed = this.runListPass(editor, ctx, {
				returnUnchecked: false,
				cleanEmpty: false,
				justLeft: null,
				settle: true,
			});
			if (!changed && !silent) new Notice("No completed items to move.");
			return;
		}

		if (ctx.settings.sortMethod === "in-place") {
			this.sortItemsInPlace(editor, silent);
			return;
		}

		if (!ctx.settings.keepSubtasks) {
			const legacy = legacyMoveContent(editor.getValue(), editor.getCursor().line, ctx);
			if (!legacy) {
				if (!silent) new Notice("No completed items to move.");
				return;
			}
			this.write(editor, legacy.content, legacy.cursorLine);
			return;
		}

		const result = moveCompletedLines(toDocLines(editor.getValue()), ctx);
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
		const ctx = this.ctxOf(editor);
		if (ctx.settings.profile === PROFILE_OFF) return;
		if (!ctx.settings.keepSubtasks) {
			const legacy = legacyReturnContent(editor.getValue(), editor.getCursor().line, cleanEmpty, ctx);
			if (legacy) this.write(editor, legacy.content, legacy.cursorLine);
			return;
		}
		const result = returnUncheckedLines(toDocLines(editor.getValue()), cleanEmpty, ctx);
		if (result) this.applyDocLines(editor, result);
	}

	private sortItemsInPlace(editor: Editor, silent = false): void {
		const content = editor.getValue();
		const cursor = editor.getCursor();

		// The cursor follows its line by tracking where each line ends up.
		const sorted = sortLinesInPlace(content, this.ctxOf(editor));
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
		const ctx = this.ctxOf(editor);
		if (this.refuseIfOff(ctx)) return;
		if (ctx.settings.sortMethod === "in-place") {
			const { content, count } = restoreInPlaceContent(editor.getValue());
			if (count === 0) {
				new Notice("No completed or half-completed items to restore.");
				return;
			}
			this.write(editor, content);
			new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
			return;
		}

		if (!ctx.settings.keepSubtasks) {
			const { content, count } = legacyRestoreContent(editor.getValue(), ctx);
			if (count === 0) {
				new Notice("No completed items to restore.");
				return;
			}
			this.write(editor, content);
			new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
			return;
		}

		const { result, count } = restoreAllLines(toDocLines(editor.getValue()), ctx);
		if (count === 0) {
			new Notice("No completed items to restore.");
			return;
		}
		this.applyDocLines(editor, result);
		new Notice(`Restored ${count} item${count !== 1 ? "s" : ""}.`);
	}

	clearCompletedArea(editor: Editor): void {
		const ctx = this.ctxOf(editor);
		if (this.refuseIfOff(ctx)) return;
		if (ctx.settings.sortMethod === "in-place") {
			const { content, count } = clearInPlaceContent(editor.getValue());
			if (count === 0) {
				new Notice("No completed items to clear.");
				return;
			}
			this.write(editor, content);
			new Notice(`Cleared ${count} completed item${count !== 1 ? "s" : ""}.`);
			return;
		}

		if (!ctx.settings.keepSubtasks) {
			const { content, count } = legacyClearContent(editor.getValue(), ctx);
			if (count === 0) {
				new Notice("Completed area is already empty.");
				return;
			}
			this.write(editor, content);
			new Notice(`Cleared ${count} item${count !== 1 ? "s" : ""}.`);
			return;
		}

		const { result, count } = clearAllLines(toDocLines(editor.getValue()), ctx);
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
		const content = editor.getValue();
		const ctx = this.ctxFor(content, this.fileOf(editor)?.path);
		if (ctx.settings.profile === PROFILE_OFF) return;
		const result = moveSuggestedTask(content, sourceLine, targetLine, text, ctx);
		if (result) this.write(editor, result.content, result.line);
	}

	// ---- Writing to the editor ----

	private applyDocLines(editor: Editor, result: DocResult): void {
		const cursor = mapCursor(result.lines, editor.getCursor().line, result.oldHeader, result.newHeader);
		this.write(editor, fromDocLines(result.lines), cursor);
	}

	private write(editor: Editor, content: string, cursorLine?: number): void {
		const ctx = this.ctxFor(content, this.fileOf(editor)?.path);
		const collapse = ctx.settings.collapseCompleted;
		const foldBefore = collapse ? completedFoldState(editor, ctx) : "open";

		this.isProcessing = true;
		this.setValuePreservingScroll(editor, content, cursorLine);
		this.isProcessing = false;

		// Obsidian unfolds a section when an edit lands in it. Fold it again,
		// unless the user had opened it to look inside.
		if (collapse && foldBefore !== "open") foldCompletedArea(editor, ctx);
	}

	private setValuePreservingScroll(editor: Editor, content: string, cursorLine?: number): void {
		this.lastCursorLine = writeEditor(editor, content, cursorLine);
		this.lastCheckboxSnapshot = checkboxSnapshot(content);
	}

	// ---- Turning CheckSorted on or off for a note or a folder ----
	// See profile.ts for how the note's property and the rules combine.

	private async toggleNote(file: TFile): Promise<void> {
		if (ownedByOtherPlugin(await this.app.vault.cachedRead(file))) {
			new Notice("This note belongs to another plugin, so CheckSorted leaves it alone.");
			return;
		}

		const wasOff = this.settingsForFile(file).profile === PROFILE_OFF;
		// The answer is kept in the settings, so nothing is written into the
		// note. A "checksorted" property the note already has would overrule
		// the settings, so that one is taken out.
		const properties: Record<string, unknown> | undefined = this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (properties?.[PROFILE_PROPERTY] !== undefined) {
			await this.app.fileManager.processFrontMatter(file, (own: Record<string, unknown>) => {
				delete own[PROFILE_PROPERTY];
			});
		}
		// Say no more than needed: list the note only where it has to differ
		// from its folder.
		this.dropRule(file.path);
		if (rulesTurnOff(file.path, this.settings) === wasOff) {
			(wasOff ? this.settings.onFolders : this.settings.offFolders).push(file.path);
		}
		await this.saveRules();
		new Notice(wasOff ? "CheckSorted is on for this note." : "CheckSorted is off for this note.");
		this.app.workspace.updateOptions();
	}

	// Takes a folder or a note out of the lists that say off, on or shopping
	// list: it is in one of those at most.
	private dropRule(key: string): void {
		const without = (paths: string[] | undefined) => (paths ?? []).filter((path) => path !== key);
		this.settings.offFolders = without(this.settings.offFolders);
		this.settings.onFolders = without(this.settings.onFolders);
		this.settings.shoppingLists = without(this.settings.shoppingLists);
	}

	// Lists a folder or a note as off or on in the settings, replacing any rule
	// it already had.
	async setRule(key: string, off: boolean): Promise<void> {
		this.dropRule(key);
		(off ? this.settings.offFolders : this.settings.onFolders).push(key);
		await this.saveRules();
	}

	// The same, for a folder or a note that is a shopping list.
	async listAsShopping(key: string): Promise<void> {
		this.dropRule(key);
		this.settings.shoppingLists.push(key);
		await this.saveRules();
	}

	// How a folder is named in the rules.
	private ruleKey(folder: TFolder): string {
		return folder.isRoot() ? VAULT_ROOT : folder.path;
	}

	// Whether notes directly inside a folder are off by the rules.
	folderRuleIsOff(folder: TFolder): boolean {
		return rulesTurnOff(folder.isRoot() ? "note" : `${folder.path}/note`, this.settings);
	}

	async toggleFolder(folder: TFolder): Promise<void> {
		const key = this.ruleKey(folder);
		const wasOff = this.folderRuleIsOff(folder);
		this.dropRule(key);
		if (!wasOff) {
			this.settings.offFolders.push(key);
		} else if (this.folderRuleIsOff(folder)) {
			// Still off because a folder above it is off: make it an exception.
			this.settings.onFolders.push(key);
		}
		await this.saveRules();
		const name = folder.isRoot() ? "the whole vault" : `"${folder.path}"`;
		new Notice(wasOff ? `CheckSorted is on in ${name}.` : `CheckSorted is off in ${name}.`);
	}

	async saveRules(): Promise<void> {
		await this.saveSettings();
		// Redraw what the plugin adds to open editors, and the lists on the
		// settings page, which Obsidian otherwise keeps as they were.
		this.app.workspace.updateOptions();
		this.settingTab.update();
	}

	// A folder or a note was renamed, moved or deleted: carry its rules along,
	// and those of everything inside a folder.
	private async ruleTargetMoved(file: TAbstractFile, oldPath: string, deleted = false): Promise<void> {
		const removeDatesIn = this.settings.removeDatesIn ?? [];
		const shoppingLists = this.settings.shoppingLists ?? [];
		const rules = this.settings.offFolders.length + this.settings.onFolders.length + removeDatesIn.length + shoppingLists.length;
		if (rules === 0) return;
		let changed = false;
		const carry = (paths: string[]): string[] => {
			const next: string[] = [];
			for (const path of paths) {
				const inside = path === oldPath || path.startsWith(`${oldPath}/`);
				if (!inside) next.push(path);
				else if (!deleted) next.push(file.path + path.slice(oldPath.length));
				changed = changed || inside;
			}
			return next;
		};
		this.settings.offFolders = carry(this.settings.offFolders);
		this.settings.onFolders = carry(this.settings.onFolders);
		this.settings.removeDatesIn = carry(removeDatesIn);
		this.settings.shoppingLists = carry(shoppingLists);
		if (changed) await this.saveRules();
	}

	// ---- Shopping lists ----
	// A note is a shopping list when the settings list it or its folder as one,
	// or when it says so in a property (see profile.ts). The usual commands
	// then follow the list rules in engine/list.ts.

	// One pass over a list note: return, settle duplicates, move. Returns
	// whether anything changed.
	private runListPass(editor: Editor, ctx: SortContext, opts: Omit<ListPassOptions, "cursorLine">): boolean {
		const result = sortListLines(toDocLines(editor.getValue()), ctx, {
			...opts,
			cursorLine: editor.getCursor().line,
		});
		if (!result) return false;
		this.applyDocLines(editor, result);
		for (const text of result.merged) new Notice(`Merged with existing item: ${text}`);
		return true;
	}

	// True while what is on screen may not be what the user means yet: the
	// autocomplete popup is open, or the keyboard is still composing a word.
	private isTextInFlux(editor: Editor): boolean {
		const cm = (editor as Editor & { cm?: EditorView }).cm;
		return this.suggest.showing || cm?.composing === true;
	}

	private collapseList(view: MarkdownView | null): void {
		if (!view) return;
		const ctx = this.ctxFor(view.editor.getValue(), view.file?.path);
		if (ctx.settings.collapseCompleted) foldCompletedArea(view.editor, ctx);
	}

	private async toggleShoppingList(view: MarkdownView): Promise<void> {
		const file = view.file;
		if (!file) return;
		// A Kanban board or a drawing cannot become a shopping list.
		if (ownedByOtherPlugin(view.editor.getValue())) {
			new Notice("CheckSorted is turned off for this note.");
			return;
		}

		const on = this.ctxFor(view.editor.getValue(), file.path).settings.profile !== SHOPPING_LIST;
		// Which notes are shopping lists is kept in the settings, so nothing is
		// written into the note. A "checksorted" property the note already has
		// would overrule the settings, so that one is taken out.
		const properties: Record<string, unknown> | undefined = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const hadProperty = properties?.[PROFILE_PROPERTY] !== undefined;
		if (hadProperty) {
			await this.app.fileManager.processFrontMatter(file, (own: Record<string, unknown>) => {
				delete own[PROFILE_PROPERTY];
			});
		}
		this.dropRule(file.path);
		if (on) {
			this.settings.shoppingLists.push(file.path);
		} else if (closestRule(file.path, this.settings) === SHOPPING_LIST) {
			// Its folder makes every note in it a shopping list: list this one
			// as an ordinary note.
			this.settings.onFolders.push(file.path);
		}
		await this.saveRules();
		new Notice(on ? "This note is now a shopping list." : "This note is no longer a shopping list.");
		if (!on) return;

		// Fold the completed area. If a property was removed, wait until the
		// editor shows the note without it.
		if (!hadProperty) {
			this.collapseList(view);
			return;
		}
		const ref = this.app.metadataCache.on("changed", (changed) => {
			if (changed !== file) return;
			this.app.metadataCache.offref(ref);
			this.collapseList(view);
		});
		this.registerEvent(ref);
	}

	private async createShoppingList(): Promise<void> {
		const folder = this.app.fileManager.getNewFileParent(this.app.workspace.getActiveFile()?.path ?? "");
		const prefix = folder.isRoot() ? "" : `${folder.path}/`;
		let path = normalizePath(`${prefix}Shopping list.md`);
		for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) {
			path = normalizePath(`${prefix}Shopping list ${n}.md`);
		}

		// Listed before it exists, so it opens as a shopping list right away.
		await this.listAsShopping(path);
		const file = await this.app.vault.create(path, "- [ ] ");
		const leaf = this.app.workspace.getLeaf(false);
		await leaf.openFile(file, { state: { mode: "source" } });
		if (leaf.view instanceof MarkdownView) {
			const editor = leaf.view.editor;
			const last = editor.lastLine();
			editor.setCursor({ line: last, ch: editor.getLine(last).length });
			editor.focus();
		}
	}

	private removeDuplicateItems(editor: Editor): void {
		const ctx = this.ctxOf(editor);
		if (ctx.settings.profile !== SHOPPING_LIST) {
			new Notice("This note is not a shopping list.");
			return;
		}
		const { result, removed } = removeDuplicateLines(toDocLines(editor.getValue()), ctx);
		if (removed === 0) {
			new Notice("No duplicate items found.");
			return;
		}
		this.applyDocLines(editor, result);
		new Notice(`Removed ${removed} duplicate item${removed !== 1 ? "s" : ""}.`);
	}

	// ---- Settings ----

	async loadSettings() {
		this.useSettings((await this.loadData()) as Partial<CheckSortedSettings> | null);
	}

	private useSettings(stored: Partial<CheckSortedSettings> | null): void {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
		// Never share the default arrays between the defaults and live settings.
		this.settings.offFolders = [...(this.settings.offFolders ?? [])];
		this.settings.onFolders = [...(this.settings.onFolders ?? [])];
		this.settings.removeDatesIn = [...(this.settings.removeDatesIn ?? [])];
		this.settings.shoppingLists = [...(this.settings.shoppingLists ?? [])];
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	// Sync, or another program, replaced the settings file. Obsidian calls
	// this with the new file in place. Take over what it says, so that a
	// choice made on another device applies here at once, and so that the
	// next save from here does not write an old copy back over it.
	async onExternalSettingsChange(): Promise<void> {
		let stored: unknown;
		try {
			stored = await this.loadData();
		} catch {
			stored = null;
		}
		// A file that is missing or cannot be read, such as one caught halfway
		// through being written, comes back empty. Taking that over would
		// reset every setting, so the settings in use stay. Obsidian calls
		// again when the file changes once more.
		if (!stored || typeof stored !== "object" || Array.isArray(stored)) return;
		this.useSettings(stored);
		this.updateRibbonIcon();
		this.updateStatusBar();
		this.refreshStatusBar();
		this.resetAutoMoveTracking();
		// Redraw what the plugin adds to open editors, and the settings page.
		this.app.workspace.updateOptions();
		this.settingTab.update();
	}
}
