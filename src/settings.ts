export interface CheckSortedSettings {
	completedAreaHierarchy: string;
	completedAreaName: string;
	showIcon: boolean;
	showStatusBar: boolean;
	autoMove: boolean;
	autocomplete: boolean;
	showDeleteButton: boolean;
	dateStamp: boolean;
	dateFormat: string;
	sortOrder: "append" | "prepend";
	sortMethod: "global" | "in-place";
	// Added in 1.2.0. Off by default so existing users see no change.
	keepSubtasks: boolean;
	readingViewAutoMove: boolean;
	touchDeleteButton: boolean;
	// Added in 1.3.0. Only affects notes turned into shopping lists.
	shoppingMergeDuplicates: boolean;
	// Rules: the folders and notes where CheckSorted is off, and the folders
	// and notes inside those where it is on again. Paths of folders (without a
	// trailing slash) and of notes; "/" is the whole vault. The names date from
	// when these held folders only.
	offFolders: string[];
	onFolders: string[];
	// Folders and notes ("/" for the whole vault) where a completion date that
	// another plugin adds to a ticked item is removed when the item is moved.
	removeDatesIn: string[];
	// Folders and notes that are shopping lists.
	shoppingLists: string[];
}

// The settings in effect for one note: the global settings, with the note's
// profile (if it has one) applied on top. See profile.ts.
export interface EffectiveSettings extends CheckSortedSettings {
	// The note's profile, or null for an ordinary note.
	profile: "shopping-list" | "off" | null;
	// Keep each item only once in the completed area.
	dedupeCompleted: boolean;
	// When an item is added that is already on the open list, keep the new one.
	mergeActiveDuplicates: boolean;
	// Keep the completed area folded.
	collapseCompleted: boolean;
	// Remove completion dates that other plugins add to ticked items.
	removeOtherDates: boolean;
}

export const DEFAULT_SETTINGS: CheckSortedSettings = {
	completedAreaHierarchy: "2",
	completedAreaName: "Completed",
	showIcon: true,
	showStatusBar: true,
	autoMove: true,
	autocomplete: true,
	showDeleteButton: true,
	dateStamp: false,
	dateFormat: "YYYY-MM-DD",
	sortOrder: "append",
	sortMethod: "global",
	keepSubtasks: false,
	readingViewAutoMove: false,
	touchDeleteButton: false,
	shoppingMergeDuplicates: true,
	offFolders: [],
	onFolders: [],
	removeDatesIn: [],
	shoppingLists: [],
};
