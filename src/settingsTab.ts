import { App, FuzzySuggestModal, PluginSettingTab, SettingDefinitionItem, TFolder } from "obsidian";
import type CheckSortedPlugin from "./main";
import { formatNow } from "./dates";
import { VAULT_ROOT } from "./profile";
import { CheckSortedSettings, DEFAULT_SETTINGS } from "./settings";

type SettingKey = keyof CheckSortedSettings;

// Lets the user pick one folder of the vault.
class FolderPicker extends FuzzySuggestModal<TFolder> {
	constructor(app: App, private onPick: (folder: TFolder) => void) {
		super(app);
		this.setPlaceholder("Choose a folder");
	}

	getItems(): TFolder[] {
		return this.app.vault.getAllFolders(true);
	}

	getItemText(folder: TFolder): string {
		return folderLabel(folder.isRoot() ? VAULT_ROOT : folder.path);
	}

	onChooseItem(folder: TFolder): void {
		this.onPick(folder);
	}
}

function folderLabel(path: string): string {
	return path === VAULT_ROOT ? "Whole vault" : path;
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
								desc: "Right-click a note, or run the command \"CheckSorted: Turn on or off for current note\". This sets the note's \"checksorted\" property to \"off\" or \"on\", which always wins over the folder rules below. Kanban boards and Excalidraw drawings are always left alone.",
							},
						],
					},
					this.folderList(
						"offFolders",
						"Turned off in these folders",
						"CheckSorted is on in every folder. Right-click a folder to turn it off there, or add one here."
					),
					this.folderList(
						"onFolders",
						"Turned on again in these folders",
						"No exceptions. A folder listed here stays on inside a folder that is turned off. To use CheckSorted only in a few folders, turn off the whole vault above and list those folders here."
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
				],
			},
		];
	}

	// A list of folders from the settings, with add and remove.
	private folderList(
		key: "offFolders" | "onFolders",
		heading: string,
		emptyState: string
	): SettingDefinitionItem<SettingKey> {
		const other = key === "offFolders" ? "onFolders" : "offFolders";
		const changed = () => void this.plugin.saveFolderRules();
		return {
			type: "list",
			heading,
			emptyState,
			items: this.plugin.settings[key].map((path) => ({ name: folderLabel(path) })),
			onDelete: (index: number) => {
				this.plugin.settings[key].splice(index, 1);
				changed();
			},
			addItem: {
				name: "Add folder",
				action: () => {
					new FolderPicker(this.app, (folder) => {
						const path = folder.isRoot() ? VAULT_ROOT : folder.path;
						const settings = this.plugin.settings;
						// A folder is in one list at most.
						settings[other] = settings[other].filter((p) => p !== path);
						if (!settings[key].includes(path)) settings[key].push(path);
						changed();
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
