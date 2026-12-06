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
// 3. The rules in the settings, which list folders and single notes as off,
//    on, or shopping lists: a rule for the note itself decides, otherwise the
//    closest listed folder. The commands and menus write here, never into
//    the note.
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

// How a rule in the settings names its target: the path of a folder or of a
// note, or "/" for the whole vault.
export const VAULT_ROOT = "/";

function ruleCovers(rule: string, notePath: string): boolean {
	return rule === VAULT_ROOT || rule === notePath || notePath.startsWith(`${rule}/`);
}

// Whether the rules in the settings turn CheckSorted off for a note. The
// closest rule decides: a rule for the note itself first, then the nearest
// listed folder. So a folder or a note that is on inside a folder that is off
// stays on. (The settings are still called offFolders and onFolders, from when
// they held folders only.)
export function rulesTurnOff(notePath: string | undefined, settings: CheckSortedSettings): boolean {
	return closestRule(notePath, settings) === PROFILE_OFF;
}

// What the rules in the settings say about a note: off, on, a shopping list,
// or nothing (null). There are three lists of folders and notes, and the
// closest rule decides, so a shopping list can sit in a vault that is
// otherwise off, and a single note can be an exception in a folder of
// shopping lists.
export function closestRule(notePath: string | undefined, settings: CheckSortedSettings): NoteSwitch {
	if (!notePath) return null;
	let closest = -1;
	let found: NoteSwitch = null;
	const consider = (rules: string[] | undefined, says: NoteSwitch) => {
		for (const rule of rules ?? []) {
			const depth = rule === VAULT_ROOT ? 0 : rule.length;
			if (ruleCovers(rule, notePath) && depth >= closest) {
				closest = depth;
				found = says;
			}
		}
	};
	consider(settings.offFolders, PROFILE_OFF);
	consider(settings.onFolders, PROFILE_ON);
	consider(settings.shoppingLists, SHOPPING_LIST);
	return found;
}

// Whether a note is in one of the listed folders, or is listed itself.
export function listCovers(list: string[] | undefined, notePath: string | undefined): boolean {
	return !!notePath && (list ?? []).some((rule) => ruleCovers(rule, notePath));
}

// Puts a note's own switch and the rules in the settings together.
export function resolveProfile(
	noteSwitch: NoteSwitch,
	notePath: string | undefined,
	settings: CheckSortedSettings
): Profile {
	// The note's own property first, then the lists in the settings.
	const says = noteSwitch ?? closestRule(notePath, settings);
	return says === PROFILE_ON ? null : says;
}

export function effectiveSettings(global: CheckSortedSettings, profile: Profile, notePath?: string): EffectiveSettings {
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
			// For the same reason, a date another plugin adds is taken off.
			removeOtherDates: true,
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
			removeOtherDates: false,
		};
	}
	return {
		...global,
		profile: null,
		dedupeCompleted: false,
		mergeActiveDuplicates: false,
		collapseCompleted: false,
		// Not while CheckSorted adds dates itself: the two cannot both hold.
		removeOtherDates: !global.dateStamp && listCovers(global.removeDatesIn, notePath),
	};
}
