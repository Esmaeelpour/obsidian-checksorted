import { App, FuzzySuggestModal, PluginSettingTab, SettingDefinitionItem, TAbstractFile, TFolder } from "obsidian";
import type CheckSortedPlugin from "./main";
import { formatNow } from "./dates";
import { VAULT_ROOT } from "./profile";
import { CheckSortedSettings, DEFAULT_SETTINGS } from "./settings";

type SettingKey = keyof CheckSortedSettings;

// How a folder or a note is named in the rules (see profile.ts).
function ruleKey(target: TAbstractFile): string {
	return target instanceof TFolder && target.isRoot() ? VAULT_ROOT : target.path;
}

// How a rule is shown: folders end in a slash, notes keep their file name.
function ruleLabel(key: string, isFolder: boolean): string {
	if (key === VAULT_ROOT) return "Whole vault";
	return isFolder ? `${key}/` : key;
}

// Lets the user pick one folder or one note of the vault.
class RuleTargetPicker extends FuzzySuggestModal<TAbstractFile> {
	constructor(app: App, private onPick: (target: TAbstractFile) => void) {
		super(app);
		this.setPlaceholder("Choose a folder or a note");
	}

	getItems(): TAbstractFile[] {
		return [...this.app.vault.getAllFolders(true), ...this.app.vault.getMarkdownFiles()];
	}

	getItemText(target: TAbstractFile): string {
		return ruleLabel(ruleKey(target), target instanceof TFolder);
	}

	onChooseItem(target: TAbstractFile): void {
		this.onPick(target);
	}
}

export class CheckSortedSettingTab extends PluginSettingTab {
	plugin: CheckSortedPlugin;

	constructor(app: App, plugin: CheckSortedPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		const isGlobal = () => this.plugin.settings.sortMethod === "global";
		const hasDateStamp = () => this.plugin.settings.dateStamp;

		return [
			{
				type: "page",
				name: "General",
				items: [
					{
						type: "group",
						heading: "Sorting & Completed Area",
						items: [
							{
								name: "Sort method",
								desc: "Choose how completed items are sorted.",
								control: {
									type: "dropdown",
									key: "sortMethod",
									options: { "global": "Global completed area", "in-place": "In-place list sorting" },
								},
							},
							{
								name: "Header level",
								desc: "Heading level for the completed area (H1–H6).",
								visible: isGlobal,
								control: {
									type: "dropdown",
									key: "completedAreaHierarchy",
									options: { "1": "H1", "2": "H2", "3": "H3", "4": "H4", "5": "H5", "6": "H6" },
								},
							},
							{
								name: "Header name",
								desc: "Text of the completed area heading.",
								visible: isGlobal,
								control: { type: "text", key: "completedAreaName", placeholder: "Completed" },
							},
							{
								name: "New items order",
								desc: "Where to place newly moved items within the completed area.",
								visible: isGlobal,
								control: {
									type: "dropdown",
									key: "sortOrder",
									options: { append: "Append (bottom)", prepend: "Prepend (top)" },
								},
							},
							{
								name: "Keep sub-tasks with their parent",
								desc: "Move a task together with its sub-tasks and indented notes. Checking a parent completes and moves its sub-tasks too; unchecking it brings them all back. When off, each checked line moves on its own.",
								visible: isGlobal,
								control: { type: "toggle", key: "keepSubtasks" },
							},
						],
					},
					{
						type: "group",
						heading: "Date Stamp",
						items: [
							{
								name: "Date stamp",
								desc: "Append a completion date when items are moved.",
								control: { type: "toggle", key: "dateStamp" },
							},
							{
								name: "Date format",
								desc: `Moment.js format string. Preview: ${formatNow(this.plugin.settings.dateFormat)}`,
								visible: hasDateStamp,
								control: { type: "text", key: "dateFormat", placeholder: "YYYY-MM-DD" },
							},
						],
					},
				],
			},
			{
				type: "page",
				name: "Interface",
				items: [
					{
						type: "group",
						heading: "Sidebar & Status Bar",
						items: [
							{
								name: "Show ribbon icon",
								desc: "Show the move-completed icon in the left sidebar.",
								control: { type: "toggle", key: "showIcon" },
							},
							{
								name: "Show status bar toggle",
								desc: "Show a button in the bottom status bar that toggles auto-move on/off and displays its current state.",
								control: { type: "toggle", key: "showStatusBar" },
							},
						],
					},
					{
						type: "group",
						heading: "Editor",
						items: [
							{
								name: "Show delete button",
								desc: "Show a × on the right of each checkbox line in the editor; click it to delete that task.",
								control: { type: "toggle", key: "showDeleteButton" },
							},
							{
								name: "Show delete button on touch screens",
								desc: "Touch screens have no hover, so keep the × visible on phones and tablets.",
								visible: () => this.plugin.settings.showDeleteButton,
								control: { type: "toggle", key: "touchDeleteButton" },
							},
							{
								name: "Task autocomplete",
								desc: "While typing in a checkbox, suggest matching tasks from elsewhere in the note. Selecting one moves that task to the line you are typing.",
								control: { type: "toggle", key: "autocomplete" },
							},
						],
					},
				],
			},
			{
				type: "page",
				name: "Behavior",
				items: [
					{
						type: "group",
						heading: "Automation",
						items: [
							{
								name: "Auto-move on complete",
								desc: "Automatically move items to the completed area when a checkbox is checked.",
								control: { type: "toggle", key: "autoMove" },
							},
							{
								name: "Auto-move in Reading view",
								desc: "Also move items when a checkbox is ticked in Reading view.",
								visible: () => this.plugin.settings.autoMove,
								control: { type: "toggle", key: "readingViewAutoMove" },
							},
						],
					},
				],
			},
			{
				type: "page",
				name: "Notes and folders",
				desc: "Choose where CheckSorted is on or off.",
				items: [
					{
						type: "group",
						heading: "One note",
						items: [
							{
								name: "Turn CheckSorted off or on for a note",
								desc: "Right-click a note, or run the command \"CheckSorted: Turn on or off for current note\". Your choice is kept in the lists below and nothing is written into the note. A \"checksorted\" property (\"off\" or \"on\") that you add to a note yourself still wins over these lists. Kanban boards and Excalidraw drawings are always left alone.",
							},
						],
					},
					this.ruleList(
						"offFolders",
						"Turned off in these folders and notes",
						"CheckSorted is on everywhere. Right-click a folder to turn it off there, or add a folder or a note here."
					),
					this.ruleList(
						"onFolders",
						"Turned on again in these folders and notes",
						"No exceptions. A folder or a note listed here stays on inside a folder that is turned off. To use CheckSorted only in a few places, turn off the whole vault above and list those folders and notes here."
					),
					this.ruleList(
						"removeDatesIn",
						"Remove completion dates in these folders and notes",
						"Nowhere. Other task plugins, such as Tasks or Task Genius, can add a date like ✅ 2026-01-31 when you tick an item. In a folder or a note listed here, CheckSorted takes that date off when it moves the item. Add the whole vault to do this everywhere. Shopping lists always do this. It has no effect while CheckSorted's own date stamp is on."
					),
				],
			},
			{
				type: "page",
				name: "Shopping lists",
				desc: "Reusable lists for groceries, packing or errands.",
				items: [
					{
						type: "group",
						heading: "Shopping lists",
						items: [
							{
								name: "How it works",
								desc: "Turn any note into a shopping list with the command \"Toggle shopping list for current note\", or start one with \"Create shopping list\". In a shopping list, ticked items move to a folded history at the bottom, newest first, and each item is kept only once. Add an item again by typing it: autocomplete suggests items from the history. Auto-move is always on in these notes, in the editor and in Reading view.",
							},
							{
								name: "Merge duplicate items",
								desc: "When you add an item that is already on the list, keep the line you just typed and remove the older one. Notes under the older item are kept.",
								control: { type: "toggle", key: "shoppingMergeDuplicates" },
							},
						],
					},
					this.ruleList(
						"shoppingLists",
						"These folders and notes are shopping lists",
						"None yet. Run the command \"Toggle shopping list for current note\" in a note, or add a note here. Add a folder to make every note in it a shopping list. Nothing is written into the notes."
					),
				],
			},
		];
	}

	// One of the lists of rules from the settings, with add and remove. A rule
	// names a folder or a single note.
	private ruleList(
		key: "offFolders" | "onFolders" | "removeDatesIn" | "shoppingLists",
		heading: string,
		emptyState: string
	): SettingDefinitionItem<SettingKey> {
		// A rule whose target is gone is shown as the kind its path looks like.
		const isFolder = (path: string) => {
			const target = this.app.vault.getAbstractFileByPath(path);
			return target ? target instanceof TFolder : !path.endsWith(".md");
		};
		return {
			type: "list",
			heading,
			emptyState,
			items: this.plugin.settings[key].map((path) => ({ name: ruleLabel(path, isFolder(path)) })),
			onDelete: (index: number) => {
				this.plugin.settings[key].splice(index, 1);
				void this.plugin.saveRules();
			},
			addItem: {
				name: "Add folder or note",
				action: () => {
					new RuleTargetPicker(this.app, (target) => {
						const rule = ruleKey(target);
						if (key === "removeDatesIn") {
							if (!this.plugin.settings.removeDatesIn.includes(rule)) this.plugin.settings.removeDatesIn.push(rule);
							void this.plugin.saveRules();
							return;
						}
						// A folder or a note is in one of the off, on and shopping
						// lists at most.
						if (key === "shoppingLists") void this.plugin.listAsShopping(rule);
						else void this.plugin.setRule(rule, key === "offFolders");
					}).open();
				},
			},
		};
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as SettingKey];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const settings = this.plugin.settings as unknown as Record<string, unknown>;
		// Empty text fields fall back to their defaults.
		if ((key === "completedAreaName" || key === "dateFormat") && !value) {
			value = DEFAULT_SETTINGS[key];
		}
		settings[key] = value;
		await this.plugin.saveSettings();

		if (key === "showIcon") this.plugin.updateRibbonIcon();
		else if (key === "showStatusBar") this.plugin.updateStatusBar();
		else if (key === "autoMove") {
			this.plugin.refreshStatusBar();
			this.plugin.resetAutoMoveTracking();
		}
		else if (key === "showDeleteButton" || key === "touchDeleteButton") this.app.workspace.updateOptions();

		// Settings that show or hide other settings.
		if (["sortMethod", "dateStamp", "autoMove", "showDeleteButton"].includes(key)) this.refreshDomState();
	}
}
