// Completion dates on a task line. CheckSorted writes " ✅ <date>"; the Tasks
// and Task Genius plugins write the same, and Dataview-style tools write
// "[completion:: <date>]". No Obsidian code here.

const STAMP_MARK = "✅";

// What may follow a date on the same line and is not part of it: a block id
// (always last on its line), a tag, a Dataview field, or another emoji field
// in the Tasks format. A stamp ends where one of these starts.
const NEXT_FIELD =
	/\s+(?:\^[A-Za-z0-9-]+\s*$|#[^\s#]|\[[^\]]*::|\([^)]*::|📅|⏳|🛫|➕|🔁|⏫|🔼|🔽|⏬|🔺|🆔|⛔|🏁|❌)/u;
const BLOCK_ID = /\s\^[A-Za-z0-9-]+\s*$/;
const DATAVIEW_COMPLETION = /\s*(?:\[completion::[^\]]*\]|\(completion::[^)]*\))/g;

// Where the first "✅ <date>" sits in a line, including the space before it.
export function stampRange(text: string, from = 0): { from: number; to: number } | null {
	const mark = text.indexOf(STAMP_MARK, from);
	if (mark < 0) return null;
	const start = text.slice(0, mark).replace(/\s+$/, "").length;
	const next = NEXT_FIELD.exec(text.slice(mark));
	return { from: start, to: next ? mark + next.index : text.length };
}

// Whether the line already says when it was completed.
export function hasCompletionDate(text: string): boolean {
	return / ✅ \S/.test(text) || /[[(]completion::/.test(text);
}

// Adds " ✅ <date>". A block id has to stay last on its line, or links to the
// block stop working, so the stamp goes in front of it.
export function addStamp(text: string, date: string): string {
	const id = BLOCK_ID.exec(text);
	if (!id) return `${text} ${STAMP_MARK} ${date}`;
	return `${text.slice(0, id.index)} ${STAMP_MARK} ${date}${text.slice(id.index)}`;
}

// Removes every "✅ <date>" and leaves the rest of the line alone.
export function removeStamp(text: string): string {
	let out = text;
	for (let range = stampRange(out); range; range = stampRange(out, range.from)) {
		out = out.slice(0, range.from) + out.slice(range.to);
	}
	return out;
}

// Removes completion dates in every form other plugins write them.
export function removeCompletionDates(text: string): string {
	return removeStamp(text).replace(DATAVIEW_COMPLETION, "");
}
