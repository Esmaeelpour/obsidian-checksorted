import type { SortContext } from "./context";
import { dropOlderCopies } from "./duplicates";
import { getHeaderRegex, getHeaderStr } from "./heading";
import { addStamp, hasCompletionDate, removeCompletionDates } from "./stamp";
import {
	CHECKED_TASK,
	DocLine,
	DocResult,
	blockEnd,
	collapseBlankRuns,
	dedent,
	indentWidth,
	reopenBlock,
	taskState,
	trimBlankEdges,
	trimTrailingBlank,
	withTaskState,
} from "./lines";

// Sorting with "Keep sub-tasks with their parent" on: a task moves between the
// main list and the completed area together with everything indented under it.

// Splits a note at the completed-area heading.
export function splitDoc(lines: DocLine[], ctx: SortContext): { main: DocLine[]; header: DocLine | null; completed: DocLine[] } {
	const headerRegex = getHeaderRegex(ctx);
	const idx = lines.findIndex((l) => headerRegex.test(l.text));
	if (idx < 0) return { main: lines, header: null, completed: [] };
	return { main: lines.slice(0, idx), header: lines[idx], completed: lines.slice(idx + 1) };
}

// Joins the main list and the completed area back into a note; the heading is
// dropped when the completed area is empty.
export function composeDoc(main: DocLine[], header: DocLine | null, completed: DocLine[], ctx: SortContext): DocResult {
	const oldHeader = header?.src ?? -1;
	const body = trimTrailingBlank(main);
	const done = trimBlankEdges(completed);
	if (done.length === 0) return { lines: body, oldHeader, newHeader: -1 };

	const heading = header ?? { text: getHeaderStr(ctx), src: -1 };
	if (body.length === 0) return { lines: [heading, ...done], oldHeader, newHeader: 0 };
	return {
		lines: [...body, { text: "", src: -1 }, heading, ...done],
		oldHeader,
		newHeader: body.length + 1,
	};
}

// Sends every unchecked task in the completed area back to the main list,
// together with its sub-tasks (reopened) and indented content.
export function returnUncheckedLines(doc: DocLine[], cleanEmpty: boolean, ctx: SortContext): DocResult | null {
	const { main, header, completed } = splitDoc(doc, ctx);
	if (!header) return null;

	const kept: DocLine[] = [];
	const returned: DocLine[] = [];
	let changed = false;

	const walk = (lines: DocLine[], from: number, to: number): void => {
		for (let i = from; i < to; ) {
			const line = lines[i];
			const state = taskState(line.text);
			if (state === null && !/^[ \t]*(?:[-*+]|\d+[.)]) /.test(line.text)) {
				kept.push(line);
				i++;
				continue;
			}
			const end = Math.min(blockEnd(lines, i), to);
			if (state === " " || state === "/") {
				if (/^[ \t]*[-*+] \[.\] \S/.test(line.text)) {
					returned.push(...reopenBlock(dedent(lines.slice(i, end), indentWidth(line.text))));
					changed = true;
					i = end;
					continue;
				}
				if (cleanEmpty) {
					// Drop the empty checkbox Obsidian inserts on Enter; keep anything under it.
					changed = true;
					i++;
					continue;
				}
			}
			kept.push(line);
			walk(lines, i + 1, end);
			i = end;
		}
	};
	walk(completed, 0, completed.length);

	if (!changed) return null;
	return composeDoc([...trimTrailingBlank(main), ...returned], header, kept, ctx);
}

// Moves every checked task in the main list into the completed area. A task
// moves together with its indented content; checking a parent moves (and
// completes) its whole sub-tree, while a checked sub-task under an open
// parent moves on its own.
export function moveCompletedLines(doc: DocLine[], ctx: SortContext): DocResult | null {
	const { main, header, completed } = splitDoc(doc, ctx);

	const kept: DocLine[] = [];
	const moved: DocLine[] = [];
	for (let i = 0; i < main.length; ) {
		if (!CHECKED_TASK.test(main[i].text)) {
			kept.push(main[i]);
			i++;
			continue;
		}
		const end = blockEnd(main, i);
		const block = dedent(main.slice(i, end), indentWidth(main[i].text)).map((line, j) => {
			if (j === 0) {
				if (ctx.settings.removeOtherDates) return { text: removeCompletionDates(line.text), src: line.src };
				const stamp = ctx.settings.dateStamp && !hasCompletionDate(line.text);
				return stamp ? { text: addStamp(line.text, ctx.formatNow(ctx.settings.dateFormat)), src: line.src } : line;
			}
			const state = taskState(line.text);
			if (state === " " || state === "/") return { text: withTaskState(line.text, "x"), src: line.src };
			// A checked sub-task may carry a date from another plugin too.
			if (ctx.settings.removeOtherDates && state !== null) return { text: removeCompletionDates(line.text), src: line.src };
			return line;
		});
		moved.push(...block);
		i = end;
	}
	if (moved.length === 0) return null;

	// Drop empty checkbox lines left in the main list and squeeze blank runs.
	const cleanMain = collapseBlankRuns(
		kept.map((line) => (/^[ \t]*[-*+] \[[xX ]\] [ \t]*$/.test(line.text) ? { text: "", src: line.src } : line))
	);
	let existing = trimBlankEdges(completed);
	let arriving = moved;
	if (ctx.settings.dedupeCompleted) {
		// Each item is kept once: the copy arriving now replaces older ones.
		const deduped = dropOlderCopies(moved, existing);
		arriving = deduped.moved;
		existing = trimBlankEdges(deduped.existing);
	}
	const done = ctx.settings.sortOrder === "prepend" ? [...arriving, ...existing] : [...existing, ...arriving];
	return composeDoc(cleanMain, header, done, ctx);
}

// Reopens everything in the completed area and puts it back in the main list.
// `count` is the number of completed tasks found.
export function restoreAllLines(doc: DocLine[], ctx: SortContext): { result: DocResult; count: number } {
	const { main, header, completed } = splitDoc(doc, ctx);
	const count = completed.filter((l) => CHECKED_TASK.test(l.text)).length;
	const restored = reopenBlock(trimBlankEdges(completed));
	return { result: composeDoc([...trimTrailingBlank(main), ...restored], header, [], ctx), count };
}

// Removes the completed area and everything in it.
export function clearAllLines(doc: DocLine[], ctx: SortContext): { result: DocResult; count: number } {
	const { main, header, completed } = splitDoc(doc, ctx);
	const count = completed.filter((l) => CHECKED_TASK.test(l.text)).length;
	return { result: composeDoc(main, header, [], ctx), count };
}

// If the completed area has no content left under its header, remove the
// header (and any trailing whitespace) so no empty section lingers.
export function dropEmptyCompletedSection(content: string, ctx: SortContext): string {
	const match = getHeaderRegex(ctx).exec(content);
	if (!match) return content;

	const afterHeader = content.substring(match.index + match[0].length);
	if (afterHeader.trim() !== "") return content;

	return content.substring(0, match.index).trimEnd();
}
