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

// ---- Rules for single notes ----

check("a note listed as off is off, and nothing else is", () => {
	const q = inFolders(["Lists/Groceries.md", "Inbox.md"]);
	assert.equal(q.autoSortContent(TICKED, "Lists/Groceries.md"), TICKED);
	assert.equal(q.autoSortContent(TICKED, "Inbox.md"), TICKED);
	assert.equal(q.autoSortContent(TICKED, "Lists/Packing.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Lists/Groceries.md.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Lists/Groceries 2.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Other/Lists/Groceries.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Other/Inbox.md"), SORTED);
});

check("a note listed as on stays on inside a folder that is off", () => {
	const q = inFolders(["Work"], ["Work/Today.md"]);
	assert.equal(q.autoSortContent(TICKED, "Work/Today.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Work/Tomorrow.md"), TICKED);
});

check("the whole vault can be off with only some notes and folders on", () => {
	const q = inFolders(["/"], ["Today.md", "Lists", "Work/Tasks.md"]);
	assert.equal(q.autoSortContent(TICKED, "Today.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Lists/a.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Work/Tasks.md"), SORTED);
	assert.equal(q.autoSortContent(TICKED, "Work/Other.md"), TICKED);
	assert.equal(q.autoSortContent(TICKED, "Tomorrow.md"), TICKED);
});

check("a rule for the note itself beats every folder rule", () => {
	const q = inFolders(["Work", "Work/Projects/Plan.md"], ["Work/Projects", "Work/Top.md"]);
	assert.equal(q.isOffNote("", "Work/a.md"), true);
	assert.equal(q.isOffNote("", "Work/Top.md"), false);
	assert.equal(q.isOffNote("", "Work/Projects/a.md"), false);
	assert.equal(q.isOffNote("", "Work/Projects/Plan.md"), true);
});

check("a note's own property wins over a rule for that note", () => {
	const on = L("---", "checksorted: on", "---", ...TICKED_LINES);
	assert.equal(inFolders(["a.md"]).ctxFor(on, "a.md").settings.profile, null);
	const off = L("---", "checksorted: off", "---", ...TICKED_LINES);
	assert.equal(inFolders(["/"], ["a.md"]).autoSortContent(off, "a.md"), off);
	const list = L("---", "checksorted: shopping-list", "---", "- [x] Milk");
	assert.equal(inFolders(["a.md"]).ctxFor(list, "a.md").settings.profile, "shopping-list");
	const kanban = L("---", "kanban-plugin: board", "---", "- [x] a");
	assert.equal(inFolders(["/"], ["a.md"]).ctxFor(kanban, "a.md").settings.profile, "off");
});

// A plugin with just enough of Obsidian around it to change the rules.
function withVault(offFolders, onFolders = [], properties = {}) {
	const q = inFolders([...offFolders], [...onFolders]);
	q.saved = 0;
	q.saveSettings = async () => { q.saved++; };
	q.settingTab = { update: () => {} };
	q.properties = properties; // by path
	q.app = {
		workspace: { updateOptions: () => {} },
		vault: { cachedRead: async () => "" },
		metadataCache: { getFileCache: (file) => ({ frontmatter: q.properties[file.path] }) },
		fileManager: {
			processFrontMatter: async (file, change) => {
				const next = { ...(q.properties[file.path] ?? {}) };
				change(next);
				q.properties[file.path] = next;
			},
		},
	};
	return q;
}
const rules = (q) => [q.settings.offFolders, q.settings.onFolders];
const pending = [];
const checkAsync = (name, fn) => pending.push(fn().then(() => check(name, () => {}), (e) => check(name, () => { throw e; })));

checkAsync("renaming or moving a note carries its rule along", async () => {
	const q = withVault(["Lists/Groceries.md", "Journal"], ["Journal/Today.md"]);
	await q.ruleTargetMoved({ path: "Lists/Food.md" }, "Lists/Groceries.md");
	await q.ruleTargetMoved({ path: "Today.md" }, "Journal/Today.md");
	assert.deepEqual(rules(q), [["Lists/Food.md", "Journal"], ["Today.md"]]);
	assert.equal(q.saved, 2);
	// A note without a rule changes nothing.
	await q.ruleTargetMoved({ path: "Lists/b.md" }, "Lists/a.md");
	assert.equal(q.saved, 2);
});

checkAsync("renaming a folder carries the rules of the notes inside it", async () => {
	const q = withVault(["Work", "Work/Projects/Plan.md"], ["Work/Top.md", "Workshop/Top.md"]);
	await q.ruleTargetMoved({ path: "Job" }, "Work");
	assert.deepEqual(rules(q), [["Job", "Job/Projects/Plan.md"], ["Job/Top.md", "Workshop/Top.md"]]);
	// Obsidian then reports each note inside it too: nothing left to do.
	await q.ruleTargetMoved({ path: "Job/Top.md" }, "Work/Top.md");
	assert.deepEqual(rules(q), [["Job", "Job/Projects/Plan.md"], ["Job/Top.md", "Workshop/Top.md"]]);
	assert.equal(q.saved, 1);
});

checkAsync("deleting a note or a folder drops its rules", async () => {
	const q = withVault(["Lists/Groceries.md", "Work"], ["Work/Top.md", "Keep.md"]);
	await q.ruleTargetMoved({ path: "Lists/Groceries.md" }, "Lists/Groceries.md", true);
	await q.ruleTargetMoved({ path: "Work" }, "Work", true);
	assert.deepEqual(rules(q), [[], ["Keep.md"]]);
});

checkAsync("a note is in one list at most", async () => {
	const q = withVault(["a.md"], ["b.md"]);
	await q.setRule("a.md", false);
	await q.setRule("b.md", false);
	await q.setRule("c.md", true);
	await q.setRule("c.md", true);
	assert.deepEqual(rules(q), [["c.md"], ["a.md", "b.md"]]);
});

checkAsync("turning a listed note on or off from its menu removes its rule and leaves the note alone", async () => {
	const off = withVault(["a.md"]);
	await off.toggleNote({ path: "a.md" });
	assert.deepEqual(rules(off), [[], []]);
	assert.deepEqual(off.properties, {});
	assert.deepEqual(notices.slice(-1), ["CheckSorted is on for this note."]);

	const on = withVault(["Work"], ["Work/a.md"]);
	await on.toggleNote({ path: "Work/a.md" });
	assert.deepEqual(rules(on), [["Work"], []]);
	assert.deepEqual(on.properties, {});
	assert.deepEqual(notices.slice(-1), ["CheckSorted is off for this note."]);
});

checkAsync("where removing the rule is not enough, the note's property does the rest", async () => {
	// Listed as off inside a folder that is off: needs "on" to come back.
	const q = withVault(["Work", "Work/a.md"]);
	await q.toggleNote({ path: "Work/a.md" });
	assert.deepEqual(rules(q), [["Work"], []]);
	assert.deepEqual(q.properties, { "Work/a.md": { checksorted: "on" } });

	// Off by its property and also listed as on: both go.
	const r = withVault([], ["a.md"], { "a.md": { checksorted: "off", tags: ["x"] } });
	await r.toggleNote({ path: "a.md" });
	assert.deepEqual(rules(r), [[], []]);
	assert.deepEqual(r.properties, { "a.md": { tags: ["x"] } });
	assert.deepEqual(notices.slice(-1), ["CheckSorted is on for this note."]);

	// No rule at all: as before, only the property changes.
	const s = withVault([]);
	await s.toggleNote({ path: "a.md" });
	assert.deepEqual(s.properties, { "a.md": { checksorted: "off" } });
	assert.equal(s.saved, 0);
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

Promise.all(pending).then(() => report("off"));
