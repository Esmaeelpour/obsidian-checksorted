// Helpers for working on a note as a list of lines. No Obsidian code here.

// A document line tagged with its original line number (-1 for inserted lines),
// so the cursor can follow its line through a rearrangement.
export interface DocLine {
	text: string;
	src: number;
}

export const TASK_LINE = /^([ \t]*[-*+] \[)(.)(\].*)$/;
export const CHECKED_TASK = /^[ \t]*[-*+] \[[xX]\] \S/;
export const DATE_STAMP = /\s*✅.*$/;

export function toDocLines(content: string): DocLine[] {
	return content.split("\n").map((text, src) => ({ text, src }));
}

export function fromDocLines(lines: DocLine[]): string {
	return lines.map((l) => l.text).join("\n");
}

export function isBlank(line: DocLine): boolean {
	return line.text.trim() === "";
}

export function indentWidth(text: string): number {
	let width = 0;
	for (const ch of text) {
		if (ch === " ") width++;
		else if (ch === "\t") width += 4;
		else break;
	}
	return width;
}

export function taskState(text: string): string | null {
	return TASK_LINE.exec(text)?.[2] ?? null;
}

export function withTaskState(text: string, state: string): string {
	return text.replace(TASK_LINE, (_, before: string, _state: string, after: string) => before + state + after);
}

// End (exclusive) of the block starting at `start`: the line itself plus every
// following line indented deeper than it (sub-tasks, notes, links, images),
// including blank lines between them, but not trailing blank lines.
export function blockEnd(lines: DocLine[], start: number): number {
	const base = indentWidth(lines[start].text);
	let last = start;
	for (let i = start + 1; i < lines.length; i++) {
		if (isBlank(lines[i])) continue;
		if (indentWidth(lines[i].text) <= base) break;
		last = i;
	}
	return last + 1;
}

// Removes `width` columns of leading indentation from every line.
export function dedent(lines: DocLine[], width: number): DocLine[] {
	return lines.map((line) => {
		let i = 0;
		let removed = 0;
		while (i < line.text.length && removed < width) {
			const ch = line.text[i];
			if (ch === " ") removed++;
			else if (ch === "\t") removed += 4;
			else break;
			i++;
		}
		return { text: line.text.slice(i), src: line.src };
	});
}

export interface DocResult {
	lines: DocLine[];
	oldHeader: number; // original line of the completed heading, -1 if there was none
	newHeader: number; // index of the heading in `lines`, -1 if it was dropped
}

export function trimTrailingBlank(lines: DocLine[]): DocLine[] {
	let end = lines.length;
	while (end > 0 && isBlank(lines[end - 1])) end--;
	return lines.slice(0, end);
}

export function trimBlankEdges(lines: DocLine[]): DocLine[] {
	let start = 0;
	let end = lines.length;
	while (start < end && isBlank(lines[start])) start++;
	while (end > start && isBlank(lines[end - 1])) end--;
	return lines.slice(start, end);
}

export function collapseBlankRuns(lines: DocLine[]): DocLine[] {
	return lines.filter((line, i) => !(isBlank(line) && i > 0 && isBlank(lines[i - 1])));
}

// Unchecks every task in a block and strips completion date stamps.
export function reopenBlock(lines: DocLine[]): DocLine[] {
	return lines.map((line) => {
		const state = taskState(line.text);
		if (state === null) return line;
		const text = state === "x" || state === "X" ? withTaskState(line.text, " ") : line.text;
		return { text: text.replace(DATE_STAMP, ""), src: line.src };
	});
}

// New line index for the cursor after a rearrangement. The cursor stays in its
// section (main list or completed area): it keeps its own line if that line
// stayed put, otherwise takes the next line that did, otherwise the closest
// line above. If its section is gone entirely, it follows its own line.
export function mapCursor(lines: DocLine[], cursor: number, oldHeader: number, newHeader: number): number {
	const inMain = oldHeader < 0 || cursor < oldHeader;
	let best = -1;
	lines.forEach((line, i) => {
		if (line.src < cursor) return;
		const fromMain = oldHeader < 0 || line.src < oldHeader;
		const toMain = newHeader < 0 || i < newHeader;
		if (fromMain !== inMain || toMain !== inMain) return;
		if (best < 0 || line.src < lines[best].src) best = i;
	});
	if (best >= 0) return best;

	const own = lines.findIndex((l) => l.src === cursor);
	if (own >= 0) return own;

	lines.forEach((line, i) => {
		if (line.src >= 0 && line.src < cursor && (best < 0 || line.src > lines[best].src)) best = i;
	});
	return Math.max(0, best);
}
