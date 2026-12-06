import {
	Editor,
	EditorPosition,
	EditorSuggest,
	EditorSuggestContext,
	EditorSuggestTriggerInfo,
} from "obsidian";
import { removeStamp } from "./engine/stamp";
import type CheckSortedPlugin from "./main";

interface CheckboxSuggestion {
	text: string;
	checked: boolean;
	line: number;
}

// Autocomplete for checkbox tasks: while typing in a checkbox, suggest tasks
// from elsewhere in the note whose text starts with what you've typed. Accepting
// a suggestion moves that task onto the line being typed (see
// CheckSortedPlugin.applyCheckboxSuggestion).
export class CheckboxSuggest extends EditorSuggest<CheckboxSuggestion> {
	private plugin: CheckSortedPlugin;

	// Whether the popup is on screen right now. While it is, the text on the
	// line may still be replaced by a suggestion.
	showing = false;

	constructor(plugin: CheckSortedPlugin) {
		super(plugin.app);
		this.plugin = plugin;
	}

	open(): void {
		super.open();
		this.showing = true;
	}

	close(): void {
		super.close();
		this.showing = false;
	}

	onTrigger(
		cursor: EditorPosition,
		editor: Editor
	): EditorSuggestTriggerInfo | null {
		if (!this.plugin.settings.autocomplete) return null;
		if (this.plugin.isOffFor(editor)) return null;

		const line = editor.getLine(cursor.line);
		const prefix = /^\s*[-*+] \[[ xX/]\] /.exec(line);
		if (!prefix) return null;

		const textStart = prefix[0].length;
		if (cursor.ch < textStart) return null;

		const query = line.substring(textStart, cursor.ch);
		if (query.trim().length === 0) return null;
		// Obsidian gives the popup to the first plugin that asks for it, so
		// only ask when there is something to offer. Otherwise another
		// plugin's menu (Tasks, for one) would never get its turn here.
		if (this.find(editor, cursor.line, query).length === 0) return null;

		return {
			start: { line: cursor.line, ch: textStart },
			end: cursor,
			query,
		};
	}

	getSuggestions(context: EditorSuggestContext): CheckboxSuggestion[] {
		return this.find(context.editor, context.start.line, context.query);
	}

	// Tasks elsewhere in the note whose text starts with what was typed.
	private find(editor: Editor, currentLine: number, typed: string): CheckboxSuggestion[] {
		const query = typed.toLowerCase();
		const lines = editor.getValue().split("\n");
		const itemRegex = /^\s*[-*+] \[([ xX/])\] (.*)$/;

		const seen = new Set<string>();
		const results: CheckboxSuggestion[] = [];

		for (let i = 0; i < lines.length && results.length < 8; i++) {
			if (i === currentLine) continue;
			const m = itemRegex.exec(lines[i]);
			if (!m) continue;

			// Match on the task text only, ignoring any "✅ <date>" stamp.
			const text = removeStamp(m[2]).trim();
			if (!text || !text.toLowerCase().startsWith(query)) continue;

			const checked = m[1] !== " " && m[1] !== "/";
			const key = `${checked ? "1" : "0"}:${text.toLowerCase()}`;
			if (seen.has(key)) continue;
			seen.add(key);

			results.push({ text, checked, line: i });
		}

		return results;
	}

	renderSuggestion(item: CheckboxSuggestion, el: HTMLElement): void {
		el.createSpan({
			cls: "checksorted-suggest-state",
			text: item.checked ? "☑" : "☐",
		});
		el.createSpan({ text: item.text });
	}

	selectSuggestion(item: CheckboxSuggestion): void {
		if (!this.context) return;
		this.plugin.applyCheckboxSuggestion(
			this.context.editor,
			item.line,
			this.context.start.line,
			item.text
		);
		this.close();
	}
}
