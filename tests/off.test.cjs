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
// These run one after another, after the plain checks, so that each sees only
// its own notices.
let pending = Promise.resolve();
const checkAsync = (name, fn) => {
	pending = pending.then(() => fn().then(() => check(name, () => {}), (e) => check(name, () => { throw e; })));
};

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

checkAsync("turning a note on or off never writes a property into it", async () => {
	// Listed as off inside a folder that is off: it is listed as on instead.
	const q = withVault(["Work", "Work/a.md"]);
	await q.toggleNote({ path: "Work/a.md" });
	assert.deepEqual(rules(q), [["Work"], ["Work/a.md"]]);
	assert.deepEqual(q.properties, {});

	// No rule at all: the note is listed as off.
	const s = withVault([]);
	await s.toggleNote({ path: "a.md" });
	assert.deepEqual(rules(s), [["a.md"], []]);
	assert.deepEqual(s.properties, {});
	assert.equal(s.isOffNote("", "a.md"), true);
	// And back on: the rule goes, and the lists are empty again.
	await s.toggleNote({ path: "a.md" });
	assert.deepEqual(rules(s), [[], []]);
	assert.deepEqual(s.properties, {});
});

checkAsync("a property the note already has is taken out, because it would overrule the lists", async () => {
	// Off by its property and also listed as on: both go, other properties stay.
	const r = withVault([], ["a.md"], { "a.md": { checksorted: "off", tags: ["x"] } });
	await r.toggleNote({ path: "a.md" });
	assert.deepEqual(rules(r), [[], []]);
	assert.deepEqual(r.properties, { "a.md": { tags: ["x"] } });
	assert.deepEqual(notices.slice(-1), ["CheckSorted is on for this note."]);

	// The whole vault is off and the note says "on": turning it off removes
	// the property, turning it on again lists the note.
	const v = withVault(["/"], [], { "Life/Groceries.md": { checksorted: "on" } });
	await v.toggleNote({ path: "Life/Groceries.md" });
	assert.deepEqual(rules(v), [["/"], []]);
	assert.deepEqual(v.properties, { "Life/Groceries.md": {} });
	await v.toggleNote({ path: "Life/Groceries.md" });
	assert.deepEqual(rules(v), [["/"], ["Life/Groceries.md"]]);
	assert.deepEqual(v.properties, { "Life/Groceries.md": {} });

	// A shopping list that is turned off becomes an ordinary note that is off.
	const l = withVault([], [], { "List.md": { checksorted: "shopping-list" } });
	await l.toggleNote({ path: "List.md" });
	assert.deepEqual(rules(l), [["List.md"], []]);
	assert.deepEqual(l.properties, { "List.md": {} });
});

// ---- Shopping lists listed in the settings ----

const withLists = (shoppingLists, offFolders = [], onFolders = []) =>
	loadPlugin("main.js", { ...DEFAULT_SETTINGS, shoppingLists, offFolders, onFolders });
const profileAt = (q, path, text = "- [ ] a") => q.ctxFor(text, path).settings.profile;

check("a note listed in the settings is a shopping list, with nothing written in it", () => {
	const q = withLists(["Life/Groceries.md"]);
	assert.equal(profileAt(q, "Life/Groceries.md"), "shopping-list");
	assert.equal(profileAt(q, "Life/Other.md"), null);
	assert.equal(profileAt(q, undefined), null);
	// It follows the shopping list rules: each item is kept once.
	const note = L("- [ ] Bread", "- [x] Milk", "", "## Completed", "- [x] Milk", "- [x] Tea");
	assert.equal(q.autoSortContent(note, "Life/Groceries.md"), L("- [ ] Bread", "", "## Completed", "- [x] Milk", "- [x] Tea"));
});

check("a listed folder makes every note in it a shopping list, with single notes as exceptions", () => {
	const q = withLists(["Lists"], ["Lists/Archive.md"], ["Lists/Plain.md"]);
	assert.equal(profileAt(q, "Lists/Groceries.md"), "shopping-list");
	assert.equal(profileAt(q, "Lists/Trips/Packing.md"), "shopping-list");
	assert.equal(profileAt(q, "Lists/Archive.md"), "off");
	assert.equal(profileAt(q, "Lists/Plain.md"), null);
	assert.equal(profileAt(q, "Listsome/a.md"), null);
});

check("a shopping list works in a vault that is otherwise off", () => {
	const q = withLists(["Life/Groceries.md"], ["/"]);
	assert.equal(profileAt(q, "Life/Groceries.md"), "shopping-list");
	assert.equal(profileAt(q, "Life/Other.md"), "off");
});

check("a note's own property still wins over the list", () => {
	const q = withLists(["a.md"]);
	assert.equal(profileAt(q, "a.md", L("---", "checksorted: off", "---", "- [ ] a")), "off");
	assert.equal(profileAt(q, "a.md", L("---", "checksorted: on", "---", "- [ ] a")), null);
	assert.equal(profileAt(withLists([]), "a.md", L("---", "checksorted: shopping-list", "---", "- [ ] a")), "shopping-list");
});

// A plugin with just enough of Obsidian around it to run the shopping list toggle.
function withListVault(settings, properties = {}) {
	const q = withVault(settings.offFolders ?? [], settings.onFolders ?? [], properties);
	q.settings.shoppingLists = [...(settings.shoppingLists ?? [])];
	q.app.metadataCache.on = () => ({});
	q.app.metadataCache.offref = () => {};
	q.registerEvent = () => {};
	return q;
}
// The note as its editor shows it: with its properties written out on top.
const viewOf = (q, path, body = "- [ ] a") => {
	const own = q.properties[path] ?? {};
	const head = Object.keys(own).length ? ["---", ...Object.entries(own).map(([k, v]) => `${k}: ${v}`), "---"] : [];
	return { file: { path }, editor: fakeEditor(L(...head, body), 0) };
};
const allRules = (q) => ({ off: q.settings.offFolders, on: q.settings.onFolders, lists: q.settings.shoppingLists });

checkAsync("\"Toggle shopping list\" lists the note in the settings and writes nothing into it", async () => {
	const q = withListVault({});
	await q.toggleShoppingList(viewOf(q, "Life/Groceries.md"));
	assert.deepEqual(allRules(q), { off: [], on: [], lists: ["Life/Groceries.md"] });
	assert.deepEqual(q.properties, {});
	assert.deepEqual(notices.slice(-1), ["This note is now a shopping list."]);
	await q.toggleShoppingList(viewOf(q, "Life/Groceries.md"));
	assert.deepEqual(allRules(q), { off: [], on: [], lists: [] });
	assert.deepEqual(q.properties, {});
	assert.deepEqual(notices.slice(-1), ["This note is no longer a shopping list."]);
});

checkAsync("the toggle takes a property out of the note, so the list decides", async () => {
	// A shopping list made with 1.3.0 carries the property: toggling removes it.
	const old = withListVault({}, { "a.md": { "checksorted": "shopping-list", tags: "x" } });
	await old.toggleShoppingList(viewOf(old, "a.md"));
	assert.deepEqual(old.properties, { "a.md": { tags: "x" } });
	assert.deepEqual(allRules(old), { off: [], on: [], lists: [] });
	// A note that says "off" becomes a shopping list: the property goes.
	const off = withListVault({}, { "a.md": { "checksorted": "off" } });
	await off.toggleShoppingList(viewOf(off, "a.md"));
	assert.deepEqual(off.properties, { "a.md": {} });
	assert.deepEqual(allRules(off), { off: [], on: [], lists: ["a.md"] });
});

checkAsync("the toggle moves the note between the lists, never into two", async () => {
	// Whole vault off, the note listed as on: it becomes a shopping list.
	const q = withListVault({ offFolders: ["/"], onFolders: ["Life/Groceries.md"] });
	await q.toggleShoppingList(viewOf(q, "Life/Groceries.md"));
	assert.deepEqual(allRules(q), { off: ["/"], on: [], lists: ["Life/Groceries.md"] });
	// In a folder of shopping lists, one note is made ordinary again.
	const f = withListVault({ shoppingLists: ["Lists"] });
	await f.toggleShoppingList(viewOf(f, "Lists/Notes.md"));
	assert.deepEqual(allRules(f), { off: [], on: ["Lists/Notes.md"], lists: ["Lists"] });
	assert.equal(profileAt(f, "Lists/Notes.md"), null);
	await f.toggleShoppingList(viewOf(f, "Lists/Notes.md"));
	assert.deepEqual(allRules(f), { off: [], on: [], lists: ["Lists", "Lists/Notes.md"] });
});

checkAsync("turning a listed shopping list off takes it out of the shopping lists", async () => {
	const q = withListVault({ shoppingLists: ["a.md"] });
	await q.toggleNote({ path: "a.md" });
	assert.deepEqual(allRules(q), { off: ["a.md"], on: [], lists: [] });
	assert.deepEqual(q.properties, {});
});

checkAsync("renaming or deleting a note carries its shopping list rule along", async () => {
	const q = withListVault({ shoppingLists: ["Life/Groceries.md", "Lists"] });
	await q.ruleTargetMoved({ path: "Life/Food.md" }, "Life/Groceries.md");
	await q.ruleTargetMoved({ path: "Shopping" }, "Lists");
	assert.deepEqual(q.settings.shoppingLists, ["Life/Food.md", "Shopping"]);
	await q.ruleTargetMoved({ path: "Life/Food.md" }, "Life/Food.md", true);
	assert.deepEqual(q.settings.shoppingLists, ["Shopping"]);
});

// ---- Settings changed by sync ----

// A plugin whose settings file is replaced from outside, as sync does.
function withSettingsFile(inUse) {
	const q = withVault(inUse.offFolders ?? [], inUse.onFolders ?? []);
	q.redrawn = 0;
	q.app.workspace.updateOptions = () => { q.redrawn++; };
	q.app.workspace.getActiveViewOfType = () => null;
	q.updateRibbonIcon = () => {};
	q.updateStatusBar = () => {};
	q.file = null; // what is on disk
	q.loadData = async () => {
		if (q.file === "throws") throw new SyntaxError("Unexpected end of JSON input");
		return q.file;
	};
	q.saveSettings = async () => { q.file = JSON.parse(JSON.stringify(q.settings)); };
	return q;
}

checkAsync("a choice synced from another device applies without a reload", async () => {
	// This device still thinks the whole vault is off.
	const q = withSettingsFile({ offFolders: ["/"] });
	assert.equal(profileAt(q, "Life/Groceries.md"), "off");
	// Another device turned the note on and sync brought its settings file.
	q.file = { offFolders: ["/"], onFolders: ["Life/Groceries.md"], shoppingLists: ["Life/Packing.md"], autoMove: false };
	await q.onExternalSettingsChange();
	assert.equal(profileAt(q, "Life/Groceries.md"), null);
	assert.equal(profileAt(q, "Life/Packing.md"), "shopping-list");
	assert.equal(profileAt(q, "Life/Other.md"), "off");
	assert.equal(q.settings.autoMove, false);
	// Settings the file does not mention keep their defaults.
	assert.equal(q.settings.completedAreaName, "Completed");
	assert.deepEqual(q.settings.removeDatesIn, []);
	assert.equal(q.redrawn, 1);
});

checkAsync("a save after a synced change keeps what the other device chose", async () => {
	const q = withSettingsFile({ offFolders: ["/"] });
	q.file = { offFolders: ["/"], onFolders: ["Life/Groceries.md"] };
	await q.onExternalSettingsChange();
	// A change made here afterwards is added to it, not written over it.
	await q.setRule("Life/Fun/Games.md", false);
	assert.deepEqual(q.file.onFolders, ["Life/Groceries.md", "Life/Fun/Games.md"]);
	assert.deepEqual(q.file.offFolders, ["/"]);
});

checkAsync("a settings file that cannot be read leaves the settings in use alone", async () => {
	// Obsidian hands over nothing for a file caught half written, or one that
	// is gone. Taking that over would reset everything to the defaults.
	for (const unreadable of [null, undefined, "", [], "throws"]) {
		const q = withSettingsFile({ offFolders: ["/"], onFolders: ["a.md"] });
		const before = q.settings;
		q.file = unreadable;
		await q.onExternalSettingsChange();
		assert.equal(q.settings, before);
		assert.equal(q.redrawn, 0);
		assert.equal(profileAt(q, "a.md"), null);
		assert.equal(profileAt(q, "b.md"), "off");
	}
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

void pending.then(() => report("off"));
