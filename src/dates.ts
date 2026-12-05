import { moment } from "obsidian";
import type { Moment } from "moment";

// Obsidian types its bundled moment as a namespace import, which is not callable
// when esModuleInterop is on, so give it an explicit call signature.
const now = moment as unknown as () => Moment;

/** Formats the current date/time with a Moment.js format string. */
export function formatNow(format: string): string {
	return now().format(format);
}
