import type { CheckSortedSettings } from "../settings";

// What the sorting engine needs from outside: the settings in effect for the
// note and a way to format today's date. Because these come in as inputs,
// nothing in engine/ depends on Obsidian: it is plain text in, text out.
export interface SortContext {
	settings: CheckSortedSettings;
	formatNow: (format: string) => string;
}
