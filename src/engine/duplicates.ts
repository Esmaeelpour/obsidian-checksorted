import { DocLine, blockEnd, collapseBlankRuns, isBlank, reopenBlock } from "./lines";
import { removeCompletionDates } from "./stamp";

// Duplicate handling works on top-level tasks only: a task at the left margin,
// together with whatever is indented under it. Indented sub-tasks are never
// compared with anything.
const TOP_TASK = /^[-*+] \[(.)\] (.*)$/;

// The text of a top-level task as written, without checkbox or date stamp.
export function itemText(line: string): string | null {
	const match = TOP_TASK.exec(line);
	return match ? removeCompletionDates(match[2]).trim() : null;
}

// Two items are the same when their whole text matches, ignoring capitals and
// extra spaces. Part of a text never matches: "Mil" is not "Milk", and "Milk"
// is not "Milk chocolate".
export function itemKey(line: string): string | null {
	const text = itemText(line);
	return text ? text.replace(/\s+/g, " ").toLowerCase() : null;
}

// A top-level task with its indented content (key set), or any other single
// line (key null).
export interface Segment {
	lines: DocLine[];
	key: string | null;
	state: string | null;
}

export function toSegments(lines: DocLine[]): Segment[] {
	const out: Segment[] = [];
	for (let i = 0; i < lines.length; ) {
		const match = TOP_TASK.exec(lines[i].text);
		const key = match ? itemKey(lines[i].text) : null;
		if (match && key) {
			const end = blockEnd(lines, i);
			out.push({ lines: lines.slice(i, end), key, state: match[1] });
			i = end;
		} else {
			out.push({ lines: [lines[i]], key: null, state: null });
			i++;
		}
	}
	return out;
}

export function fromSegments(segments: Segment[]): DocLine[] {
	return segments.flatMap((segment) => segment.lines);
}

export function isDone(segment: Segment): boolean {
	return segment.state === "x" || segment.state === "X";
}

// What an indented line is compared by when two copies of an item are merged.
function childKey(text: string): string {
	const trimmed = text.trim();
	const task = /^[-*+] \[.\] (.*)$/.exec(trimmed);
	return task ? `task:${removeCompletionDates(task[1]).trim().replace(/\s+/g, " ").toLowerCase()}` : trimmed;
}

// Moves the notes and sub-items of `removed` under `survivor`, skipping any the
// survivor already has, so nothing written under an item is lost in a merge.
export function absorb(survivor: Segment, removed: Segment, reopen: boolean): void {
	let extra = removed.lines.slice(1).filter((line) => !isBlank(line));
	if (reopen) extra = reopenBlock(extra);
	const have = new Set(survivor.lines.slice(1).map((line) => childKey(line.text)));
	for (const line of extra) {
		const key = childKey(line.text);
		if (have.has(key)) continue;
		have.add(key);
		survivor.lines.push(line);
	}
}

// For items on their way into the completed area: drops the older copies
// already there (and repeats among the moved items themselves), so each item
// appears once, in its newest position.
export function dropOlderCopies(
	moved: DocLine[],
	existing: DocLine[]
): { moved: DocLine[]; existing: DocLine[] } {
	const fresh = new Map<string, Segment>();
	const movedSegments = toSegments(moved).filter((segment) => {
		if (!segment.key) return true;
		const first = fresh.get(segment.key);
		if (!first) {
			fresh.set(segment.key, segment);
			return true;
		}
		absorb(first, segment, false);
		return false;
	});

	let dropped = false;
	const kept = toSegments(existing).filter((segment) => {
		const newer = segment.key && isDone(segment) ? fresh.get(segment.key) : undefined;
		if (!newer) return true;
		absorb(newer, segment, false);
		dropped = true;
		return false;
	});

	return {
		moved: fromSegments(movedSegments),
		existing: dropped ? collapseBlankRuns(fromSegments(kept)) : existing,
	};
}
