import type { CheckSortedSettings, EffectiveSettings } from "./settings";

// What CheckSorted does in a note is decided per note, in this order:
//
// 1. A note that is another plugin's data (a Kanban board, an Excalidraw
//    drawing) is always left alone.
// 2. The note's own property, if it has one:
//
//      ---
//      checksorted: off             leave this note alone
//      checksorted: on              work here, even in a folder that is off
//      checksorted: shopping-list   a reusable list (see engine/list.ts)
//      ---
//
// 3. The folder rules in the settings: the closest listed folder decides.
// 4. Otherwise CheckSorted is on, with the global settings.
//
// The result is a profile: not a separate mode with its own code, but a named
// set of option values applied on top of the global settings for that note.
export const PROFILE_PROPERTY = "checksorted";
export const SHOPPING_LIST = "shopping-list";
export const PROFILE_OFF = "off";
export const PROFILE_ON = "on";

type Profile = EffectiveSettings["profile"];
// What a note says about itself; null when it says nothing.
export type NoteSwitch = "shopping-list" | "off" | "on" | null;

// Notes that are really another plugin's data, stored as Markdown. Sorting
// their task lines would break them.
const OTHER_PLUGIN_PROPERTIES = ["kanban-plugin", "excalidraw-plugin"];
const OTHER_PLUGIN_LINE = new RegExp(`^(?:${OTHER_PLUGIN_PROPERTIES.join("|")}):`, "m");

// The properties block at the top of a note, as text, or null if it has none.
function propertiesText(content: string): string | null {
	if (!content.startsWith("---")) return null;
	const end = content.indexOf("\n---", 3);
	if (end < 0) return null;
	const properties = content.slice(0, end);
	return /^---[ \t]*\r?\n/.test(properties + "\n") ? properties : null;
}

// Whether the note belongs to another plugin, going by its properties.
export function ownedByOtherPlugin(content: string): boolean {
	const properties = propertiesText(content);
	return properties !== null && OTHER_PLUGIN_LINE.test(properties);
}

// Reads what a note says about itself straight from its text, so it is always
// in step with what is on screen. `content` only needs to hold the properties.
export function readNoteSwitch(content: string): NoteSwitch {
	const properties = propertiesText(content);
	if (properties === null) return null;
	if (OTHER_PLUGIN_LINE.test(properties)) return PROFILE_OFF;
	const match = /^checksorted:[ \t]*["']?([\w-]+)["']?[ \t]*\r?$/m.exec(properties);
	return noteSwitchFromValue(match?.[1]);
}

// The same, from a single already parsed property value.
export function noteSwitchFromValue(value: unknown): NoteSwitch {
	if (value === SHOPPING_LIST) return SHOPPING_LIST;
	// "off" and "on" may arrive as text or, depending on how the properties
	// were parsed, as false and true.
	if (value === PROFILE_OFF || value === "false" || value === false) return PROFILE_OFF;
	if (value === PROFILE_ON || value === "true" || value === true) return PROFILE_ON;
	return null;
}

// The same as ownedByOtherPlugin, from a note's parsed properties.
export function propertiesOwnedByOtherPlugin(properties: Record<string, unknown> | undefined): boolean {
	return !!properties && OTHER_PLUGIN_PROPERTIES.some((key) => properties[key] !== undefined);
}

// The same as readNoteSwitch, from all of a note's parsed properties.
export function noteSwitchFromProperties(properties: Record<string, unknown> | undefined): NoteSwitch {
	if (!properties) return null;
	if (propertiesOwnedByOtherPlugin(properties)) return PROFILE_OFF;
	return noteSwitchFromValue(properties[PROFILE_PROPERTY]);
}

// How a folder is written in the folder rules: its path, or "/" for the vault.
export const VAULT_ROOT = "/";

function folderHolds(folder: string, notePath: string): boolean {
	return folder === VAULT_ROOT || notePath.startsWith(`${folder}/`);
}

// Whether the folder rules turn CheckSorted off for a note. The closest listed
// folder decides: a folder that is on inside one that is off stays on.
export function folderIsOff(notePath: string | undefined, settings: CheckSortedSettings): boolean {
	if (!notePath) return false;
	let closest = -1;
	let off = false;
	const consider = (folders: string[] | undefined, isOff: boolean) => {
		for (const folder of folders ?? []) {
			const depth = folder === VAULT_ROOT ? 0 : folder.length;
			if (folderHolds(folder, notePath) && depth >= closest) {
				closest = depth;
				off = isOff;
			}
		}
	};
	consider(settings.offFolders, true);
	consider(settings.onFolders, false);
	return off;
}

// Puts a note's own switch and the folder rules together.
export function resolveProfile(
	noteSwitch: NoteSwitch,
	notePath: string | undefined,
	settings: CheckSortedSettings
): Profile {
	if (noteSwitch === PROFILE_ON) return null;
	if (noteSwitch !== null) return noteSwitch;
	return folderIsOff(notePath, settings) ? PROFILE_OFF : null;
}

export function effectiveSettings(global: CheckSortedSettings, profile: Profile): EffectiveSettings {
	if (profile === SHOPPING_LIST) {
		return {
			...global,
			profile,
			// A shopping list is ticked off as you go, often in Reading view on a
			// phone, so it always sorts itself, newest first, with notes attached.
			autoMove: true,
			readingViewAutoMove: true,
			sortMethod: "global",
			sortOrder: "prepend",
			keepSubtasks: true,
			// Items are reused, so a completion date would go stale.
			dateStamp: false,
			dedupeCompleted: true,
			mergeActiveDuplicates: global.shoppingMergeDuplicates !== false,
			collapseCompleted: true,
		};
	}
	if (profile === PROFILE_OFF) {
		return {
			...global,
			profile,
			// Nothing sorts itself, and nothing is offered or added in the editor.
			autoMove: false,
			readingViewAutoMove: false,
			autocomplete: false,
			showDeleteButton: false,
			dedupeCompleted: false,
			mergeActiveDuplicates: false,
			collapseCompleted: false,
		};
	}
	return {
		...global,
		profile: null,
		dedupeCompleted: false,
		mergeActiveDuplicates: false,
		collapseCompleted: false,
	};
}
