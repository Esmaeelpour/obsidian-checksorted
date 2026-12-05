// Loads a built main.js outside Obsidian, with just enough of the "obsidian"
// module and the editor faked to exercise the sorting logic.
const Module = require("node:module");
const path = require("node:path");

// Every notice the plugin shows, in order. Tests may empty it.
const notices = [];
const originalLoad = Module._load;
class Base {}
Module._load = (request, parent, isMain) =>
	request === "obsidian"
		? {
				Plugin: Base,
				EditorSuggest: Base,
				PluginSettingTab: Base,
				MarkdownView: class {},
				TFile: class {},
				TFolder: class {},
				FuzzySuggestModal: Base,
				editorInfoField: {},
				editorLivePreviewField: {},
				moment: () => ({ format: () => "2026-09-28" }),
				addIcon: () => {},
				Notice: class { constructor(message) { notices.push(message); } },
		  }
		: originalLoad(request, parent, isMain);
global.window = { requestAnimationFrame: () => {} };

const DEFAULT_SETTINGS = {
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
};

function loadPlugin(file, settings) {
	const resolved = path.resolve(file);
	delete require.cache[resolved];
	const Plugin = require(resolved).default;
	const plugin = new Plugin();
	plugin.settings = settings;
	return plugin;
}

// A minimal stand-in for Obsidian's Editor. `edits` records every write.
function fakeEditor(text, cursorLine = 0, cursorCh = 0) {
	let value = text;
	let cursor = { line: cursorLine, ch: cursorCh };
	const edits = [];
	const lines = () => value.split("\n");
	const offsetToPos = (offset) => {
		const before = value.slice(0, offset).split("\n");
		return { line: before.length - 1, ch: before[before.length - 1].length };
	};
	const posToOffset = (pos) => lines().slice(0, pos.line).reduce((n, l) => n + l.length + 1, 0) + pos.ch;
	return {
		edits,
		getValue: () => value,
		setValue: (v) => { edits.push({ kind: "setValue" }); value = v; },
		replaceRange: (text, from, to = from) => {
			const a = posToOffset(from);
			const b = posToOffset(to);
			edits.push({ kind: "replaceRange", removed: b - a, inserted: text.length });
			value = value.slice(0, a) + text + value.slice(b);
		},
		// Like CodeMirror, all changes refer to the document before the transaction.
		transaction: ({ changes = [] }) => {
			const resolved = changes
				.map((c) => ({ from: posToOffset(c.from), to: posToOffset(c.to ?? c.from), text: c.text }))
				.sort((x, y) => y.from - x.from);
			for (let i = 1; i < resolved.length; i++) {
				if (resolved[i].to >= resolved[i - 1].from) throw new Error("overlapping or touching changes");
			}
			edits.push({
				kind: "transaction",
				changes: resolved.length,
				removed: resolved.reduce((n, c) => n + c.to - c.from, 0),
				inserted: resolved.reduce((n, c) => n + c.text.length, 0),
				ranges: resolved.map((c) => [c.from, c.to]),
			});
			for (const c of resolved) value = value.slice(0, c.from) + c.text + value.slice(c.to);
		},
		offsetToPos,
		getCursor: () => cursor,
		setCursor: (c) => { cursor = c; },
		getScrollInfo: () => ({ left: 0, top: 0 }),
		scrollTo: () => {},
		lineCount: () => lines().length,
		getLine: (n) => lines()[n] ?? "",
	};
}

// Runs one plugin operation the way the editor would trigger it.
function run(plugin, op, text, cursorLine = 0, cursorCh = 0) {
	const editor = fakeEditor(text, cursorLine, cursorCh);
	switch (op) {
		case "move": plugin.moveCompletedItems(editor, false); break;
		case "moveSilent": plugin.moveCompletedItems(editor, true); break;
		case "return": plugin.returnUncheckedItems(editor, false); break;
		case "returnClean": plugin.returnUncheckedItems(editor, true); break;
		case "restore": plugin.restoreCompletedItems(editor); break;
		case "clear": plugin.clearCompletedArea(editor); break;
		case "sync": plugin.returnUncheckedItems(editor, true); plugin.moveCompletedItems(editor); break; // ribbon icon
		default: throw new Error(`unknown op ${op}`);
	}
	return { text: editor.getValue(), cursor: editor.getCursor(), edits: editor.edits };
}

let failures = 0;
let passes = 0;
function check(name, fn) {
	try {
		fn();
		passes++;
	} catch (e) {
		failures++;
		console.log(`FAIL ${name}\n${e.message}\n`);
	}
}
function report(label) {
	console.log(`${label}: ${passes} passed, ${failures} failed`);
	if (failures) process.exitCode = 1;
}

module.exports = { DEFAULT_SETTINGS, loadPlugin, fakeEditor, run, check, report, notices };
