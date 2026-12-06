import type { SortContext } from "./context";
import { addStamp, hasCompletionDate, removeCompletionDates, removeStamp } from "./stamp";

// The "In-place list sorting" method: completed tasks stay in their own list.

// Sorts each list so completed items sink below open ones, keeping every item
// with its children. Returns the new lines and, for each, its original index.
export function sortLinesInPlace(content: string, ctx: SortContext): { lines: string[]; src: number[] } {
	const lines = content.split("\n");
	const outLines: string[] = [];
	const outSrc: number[] = [];
	const listItemRegex = /^([ \t]*)([-*+]|\d+\.) (?:\[([ xX/])\] )?(.*)$/;

	interface Node {
		indent: number;
		originalLine: string;
		state: number; // 0=unchecked/none, 1=half, 2=checked
		children: Node[];
		isContinuation: boolean;
		order: number;
	}

	let i = 0;
	while (i < lines.length) {
		if (listItemRegex.test(lines[i])) {
			const blockStart = i;
			const blockLines: string[] = [];
			while (i < lines.length) {
				const line = lines[i];
				if (line.trim() === "") {
					let nextNonEmpty = i + 1;
					while (nextNonEmpty < lines.length && lines[nextNonEmpty].trim() === "") nextNonEmpty++;
					if (nextNonEmpty < lines.length) {
						const nextLine = lines[nextNonEmpty];
						const match = listItemRegex.exec(nextLine);
						const isIndented = /^[ \t]+/.test(nextLine);
						if (match || isIndented) {
							blockLines.push(line);
							i++;
							continue;
						}
					}
					break;
				}
				const match = listItemRegex.exec(line);
				const isIndented = /^[ \t]+/.test(line);
				if (match || isIndented) {
					blockLines.push(line);
					i++;
				} else {
					break;
				}
			}

			const root: Node = { indent: -1, originalLine: "", state: 0, children: [], isContinuation: false, order: 0 };
			const stack: Node[] = [root];

			for (let j = 0; j < blockLines.length; j++) {
				let line = blockLines[j];
				const match = listItemRegex.exec(line);
				if (match) {
					const indent = match[1].length;
					const checkbox = match[3];
					let state = 0;
					if (checkbox === "/") state = 1;
					else if (checkbox === "x" || checkbox === "X") {
						state = 2;
						if (ctx.settings.removeOtherDates) {
							line = removeCompletionDates(line);
						} else if (ctx.settings.dateStamp && !hasCompletionDate(line)) {
							line = addStamp(line, ctx.formatNow(ctx.settings.dateFormat));
						}
					}

					const node: Node = {
						indent,
						originalLine: line,
						state,
						children: [],
						isContinuation: false,
						order: j
					};

					while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
						stack.pop();
					}

					stack[stack.length - 1].children.push(node);
					stack.push(node);
				} else {
					const node: Node = {
						indent: Infinity,
						originalLine: line,
						state: 0,
						children: [],
						isContinuation: true,
						order: j
					};
					stack[stack.length - 1].children.push(node);
				}
			}

			const sortNode = (node: Node) => {
				node.children.sort((a, b) => {
					if (a.isContinuation && !b.isContinuation) return -1;
					if (!a.isContinuation && b.isContinuation) return 1;
					if (a.state !== b.state) return a.state - b.state;
					return a.order - b.order;
				});
				for (const child of node.children) {
					sortNode(child);
				}
			};

			sortNode(root);

			const flatten = (node: Node) => {
				for (const child of node.children) {
					outLines.push(child.originalLine);
					outSrc.push(blockStart + child.order);
					flatten(child);
				}
			};
			flatten(root);
		} else {
			outLines.push(lines[i]);
			outSrc.push(i);
			i++;
		}
	}
	return { lines: outLines, src: outSrc };
}

// Unchecks every completed or half-completed task where it stands.
export function restoreInPlaceContent(content: string): { content: string; count: number } {
	const lines = content.split("\n");
	let count = 0;
	const lineRegex = /^([ \t]*[-*+] )\[[xX/]\] (.*)$/;
	for (let i = 0; i < lines.length; i++) {
		const match = lineRegex.exec(lines[i]);
		if (match) {
			const prefix = match[1];
			const rest = removeStamp(match[2]);
			lines[i] = `${prefix}[ ] ${rest}`;
			count++;
		}
	}
	return { content: lines.join("\n"), count };
}

// Deletes every completed task where it stands, with the notes indented under it.
export function clearInPlaceContent(content: string): { content: string; count: number } {
	const lines = content.split("\n");
	const newLines: string[] = [];
	let count = 0;
	const checkedRegex = /^[ \t]*[-*+] \[[xX]\]/;
	for (let i = 0; i < lines.length; i++) {
		if (checkedRegex.test(lines[i])) {
			count++;
			const baseIndentMatch = /^[ \t]*/.exec(lines[i]);
			const baseIndent = baseIndentMatch ? baseIndentMatch[0].length : 0;
			while (i + 1 < lines.length) {
				const nextLine = lines[i + 1];
				if (nextLine.trim() === "") {
					let nextNonEmpty = i + 2;
					while (nextNonEmpty < lines.length && lines[nextNonEmpty].trim() === "") nextNonEmpty++;
					if (nextNonEmpty < lines.length && /^[ \t]+/.test(lines[nextNonEmpty])) {
						const nextIndent = /^[ \t]*/.exec(lines[nextNonEmpty])![0].length;
						if (nextIndent > baseIndent) {
							i = nextNonEmpty;
							continue;
						}
					}
					break;
				}
				const isListItem = /^[ \t]*[-*+]/.test(nextLine);
				const nextIndent = /^[ \t]*/.exec(nextLine)![0].length;
				if (!isListItem && nextIndent > baseIndent) {
					i++;
				} else {
					break;
				}
			}
		} else {
			newLines.push(lines[i]);
		}
	}
	return { content: newLines.join("\n"), count };
}
