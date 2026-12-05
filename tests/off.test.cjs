// Notes CheckSorted leaves alone: `checksorted: off`, and notes that are
// another plugin's data (Kanban boards, Excalidraw drawings).
// Run after `npm run build`: node tests/off.test.cjs
const assert = require("node:assert/strict");
const { DEFAULT_SETTINGS, loadPlugin, fakeEditor, check, report, notices } = require("./helpers.cjs");

const L = (...lines) => lines.join("\n");
const OFF_NOTICE = "CheckSorted is turned off for this note.";

const KANBAN = L(
	"---", "", "kanban-plugin: board", "", "---", "",
	"## Todo", "", "- [ ] card A", "- [x] card B", "",
	"## Done", "", "**Complete**", "- [x] card C", "",
	"%% kanban:settings", "```", '{"kanban-plugin":"board"}', "```", "%%"
);
const EXCALIDRAW = L("---", "excalidraw-plugin: parsed", "tags: [excalidraw]", "---", "- [x] text element", "- [ ] another");
const OFF = L("---", "checksorted: off", "---", "- [ ] a", "- [x] b", "", "## Completed", "- [ ] c", "- [x] d");

// Every sort method and both rule sets must leave these notes alone.
const variants = [
	{},
	{ keepSubtasks: true },
	{ sortMethod: "in-place" },
	{ dateStamp: true, sortOrder: "prepend" },
];

function runCommand(plugin, name, text) {
	const editor = fakeEditor(text, 0);
	notices.length = 0;
	if (name === "ribbon") {
		plugin.returnUncheckedItems(editor, true);
		plugin.moveCompletedItems(editor);
	} else {
		plugin[name](editor);
	}
	return { text: editor.getValue(), edits: editor.edits.length, notices: [...notices] };
}

for (const [label, note] of [["checksorted: off", OFF], ["a Kanban board", KANBAN], ["an Excalidraw drawing", EXCALIDRAW]]) {
	check(`${label}: nothing sorts itself, in the editor or in Reading view`, () => {
		for (const settings of variants) {
			const p = loadPlugin("main.js", { ...DEFAULT_SETTINGS, readingViewAutoMove: true, ...settings });
			const effective = p.ctxFor(note).settings;
			assert.equal(effective.profile, "off");
			assert.deepEqual([effective.autoMove, effective.readingViewAutoMove], [false, false]);
			assert.equal(p.autoSortContent(note), note);
			const editor = fakeEditor(note, 0);
			p.moveCompletedItems(editor, true); // what auto-move would call
			p.returnUncheckedItems(editor, false);
			assert.equal(editor.getValue(), note);
			assert.equal(editor.edits.length, 0);
		}
	});

	check(`${label}: commands change nothing and say why`, () => {
		for (const settings of variants) {
			const p = loadPlugin("main.js", { ...DEFAULT_SETTINGS, ...settings });
			for (const command of ["moveCompletedItems", "restoreCompletedItems", "clearCompletedArea", "ribbon"]) {
				const r = runCommand(p, command, note);
				assert.equal(r.text, note, command);
				assert.equal(r.edits, 0, command);
				assert.deepEqual(r.notices, [OFF_NOTICE], command);
			}
		}
	});

	check(`${label}: no autocomplete, no delete buttons, no suggestion applied`, () => {
		const p = loadPlugin("main.js", { ...DEFAULT_SETTINGS });
		const effective = p.ctxFor(note).settings;
		assert.deepEqual([effective.autocomplete, effective.showDeleteButton], [false, false]);
		assert.equal(p.isOffFor(fakeEditor(note, 0)), true);
		const editor = fakeEditor(note, 0);
		const lines = note.split("\n");
		p.applyCheckboxSuggestion(editor, lines.length - 1, lines.findIndex((l) => l.startsWith("- [")), "picked");
		assert.equal(editor.getValue(), note);
	});
}

const p = loadPlugin("main.js", { ...DEFAULT_SETTINGS });
const profileOf = (text) => p.ctxFor(text).settings.profile;

check("ways to write the off switch", () => {
	assert.equal(profileOf(L("---", "checksorted: off", "---", "- [x] a")), "off");
	assert.equal(profileOf(L("---", "checksorted: false", "---", "- [x] a")), "off");
	assert.equal(profileOf(L("---", 'checksorted: "off"', "---", "- [x] a")), "off");
	assert.equal(profileOf(L("---", "tags: [a]", "checksorted: off", "aliases: []", "---")), "off");
});

check("another plugin's note stays off even if it is marked as a shopping list", () => {
	assert.equal(profileOf(L("---", "kanban-plugin: board", "checksorted: shopping-list", "---", "- [x] a")), "off");
});

check("ordinary notes are not affected", () => {
	assert.equal(profileOf(L("- [x] a")), null);
	assert.equal(profileOf(L("---", "tags: [kanban-plugin]", "---", "- [x] a")), null);
	assert.equal(profileOf(L("---", "title: off", "---", "- [x] a")), null);
	assert.equal(profileOf(L("---", "checksorted: on", "---", "- [x] a")), null);
	assert.equal(profileOf(L("Some text", "kanban-plugin: board", "- [x] a")), null);
	assert.equal(p.isOffFor(fakeEditor(L("- [x] a"), 0)), false);
	const note = L("---", "title: x", "---", "- [ ] a", "- [x] b");
	assert.equal(p.autoSortContent(note), L("---", "title: x", "---", "- [ ] a", "", "## Completed", "- [x] b"));
});

// ---- Folder rules ----

const inFolders = (offFolders, onFolders = []) => loadPlugin("main.js", { ...DEFAULT_SETTINGS, offFolders, onFolders });
const TICKED_LINES = ["- [ ] a", "- [x] b"];
const TICKED = L(...TICKED_LINES);
const SORTED = L("- [ ] a", "", "## Completed", "- [x] b");

check("a folder that is off turns off every note in it, at any depth", () => {
	const q = inFolders(["Journal"]);
	assert.equal(q.autoSortContent(TICKED, "Journal/2026-12-05.md"), TICKED);
	assert.equal(q.autoSortContent(TICKED, "Journal/2026/December/05.md"), TICKED);
	assert.equal(q.isOffNote("", "Journal/x.md"), true);
});

check("other folders are not affected, including ones with a similar name", () => {
	const q = inFolders(["Journal"]);
	assert.equal(q.autoSortContent(TICKED, "Projects/x.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Journal archive/x.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Journal.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED), SORTED);
});

check("the closest folder rule decides", () => {
	const q = inFolders(["Work", "Work/Projects/Old"], ["Work/Projects"]);
	assert.equal(q.isOffNote("", "Work/a.md"), true);
	assert.equal(q.isOffNote("", "Work/Projects/a.md"), false);
	assert.equal(q.isOffNote("", "Work/Projects/New/a.md"), false);
	assert.equal(q.isOffNote("", "Work/Projects/Old/a.md"), true);
});

check("the whole vault can be off with only some folders on", () => {
	const q = inFolders(["/"], ["Lists"]);
	assert.equal(q.autoSortContent(TICKED, "a.md"), TICKED);
	assert.equal(q.autoSortContent(TICKED, "Anything/a.md"), TICKED);
	assert.equal(q.autoSortContent(TICKED, "Lists/a.md"), SORTED);
});

check("a note's own property wins over its folder", () => {
	const q = inFolders(["Journal"]);
	const on = L("---", "checksorted: on", "---", ...TICKED_LINES);
	assert.equal(q.autoSortContent(on, "Journal/a.md"), L("---", "checksorted: on", "---", "- [ ] a", "", "## Completed", "- [x] b"));
	const list = L("---", "checksorted: shopping-list", "---", "- [x] Milk");
	assert.equal(q.ctxFor(list, "Journal/a.md").settings.profile, "shopping-list");
	const off = L("---", "checksorted: off", "---", ...TICKED_LINES);
	assert.equal(inFolders([], ["Lists"]).autoSortContent(off, "Lists/a.md"), off);
});

check("another plugin's note stays off even with checksorted: on", () => {
	const q = inFolders([]);
	assert.equal(q.ctxFor(L("---", "kanban-plugin: board", "checksorted: on", "---", "- [x] a"), "a.md").settings.profile, "off");
});

check("commands in a folder that is off change nothing and say why", () => {
	const q = inFolders(["Journal"]);
	q.fileOf = () => ({ path: "Journal/a.md" });
	for (const command of ["moveCompletedItems", "restoreCompletedItems", "clearCompletedArea", "ribbon"]) {
		const r = runCommand(q, command, L("- [ ] a", "- [x] b", "", "## Completed", "- [x] c"));
		assert.equal(r.edits, 0, command);
		assert.deepEqual(r.notices, [OFF_NOTICE], command);
	}
	q.fileOf = () => ({ path: "Projects/a.md" });
	assert.equal(runCommand(q, "moveCompletedItems", TICKED).text, SORTED);
});

check("\"Remove duplicate items\" still only applies to shopping lists", () => {
	const r = runCommand(p, "removeDuplicateItems", OFF);
	assert.equal(r.text, OFF);
	assert.deepEqual(r.notices, ["This note is not a shopping list."]);
});

report("off");
