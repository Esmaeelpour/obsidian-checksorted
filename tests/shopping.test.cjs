// Shopping lists: notes with the property `checksorted: shopping-list`.
// Run after `npm run build`: node tests/shopping.test.cjs
const assert = require("node:assert/strict");
const { DEFAULT_SETTINGS, loadPlugin, fakeEditor, check, report, notices } = require("./helpers.cjs");

const L = (...lines) => lines.join("\n");
const FM = ["---", "checksorted: shopping-list", "---"]; // lines 0-2 of every list below
const plugin = (overrides = {}) => loadPlugin("main.js", { ...DEFAULT_SETTINGS, ...overrides });
const p = plugin();

// One auto-move pass in the editor, as the plugin runs it after an edit.
function pass(pl, text, { cursor = 0, justLeft = null, settle = true, returnUnchecked = true, cleanEmpty = false } = {}) {
	const editor = fakeEditor(text, cursor);
	notices.length = 0;
	pl.runListPass(editor, pl.ctxFor(text), { returnUnchecked, cleanEmpty, justLeft, settle });
	return { text: editor.getValue(), cursor: editor.getCursor(), edits: editor.edits, notices: [...notices] };
}

// ---- Ticking items ----

check("a ticked item goes to the top of the history and replaces its older copy", () => {
	const input = L(...FM, "- [ ] Eggs", "- [x] Milk", "", "## Completed", "- [x] Bread", "- [x] milk");
	assert.equal(pass(p, input, { cursor: 3 }).text, L(...FM, "- [ ] Eggs", "", "## Completed", "- [x] Milk", "- [x] Bread"));
});

check("notes under the older copy are kept on the new one", () => {
	const input = L(...FM, "- [x] Milk", "", "## Completed", "- [x] Bread", "- [x] Milk", "    lactose free");
	assert.equal(pass(p, input, { cursor: 0 }).text, L(...FM, "", "## Completed", "- [x] Milk", "    lactose free", "- [x] Bread"));
});

check("the same note is not repeated when both copies have it", () => {
	const input = L(...FM, "- [x] Milk", "    lactose free", "", "## Completed", "- [x] Milk", "    lactose free");
	assert.equal(pass(p, input).text, L(...FM, "", "## Completed", "- [x] Milk", "    lactose free"));
});

check("two copies ticked at once leave one in the history", () => {
	const input = L(...FM, "- [x] Milk", "- [x] milk", "- [ ] Eggs");
	assert.equal(pass(p, input, { cursor: 5 }).text, L(...FM, "- [ ] Eggs", "", "## Completed", "- [x] Milk"));
});

check("unticking an item in the history brings it back", () => {
	const input = L(...FM, "- [ ] Eggs", "", "## Completed", "- [ ] Milk", "- [x] Bread");
	assert.equal(pass(p, input, { cursor: 3 }).text, L(...FM, "- [ ] Eggs", "- [ ] Milk", "", "## Completed", "- [x] Bread"));
});

check("a pass is written to the editor as one change", () => {
	const input = L(...FM, "- [ ] Eggs", "- [x] Milk", "- [ ] milk chocolate", "", "## Completed", "- [x] milk", "- [x] Eggs");
	const r = pass(p, input, { cursor: 5 });
	assert.equal(r.edits.length, 1);
	assert.equal(r.edits[0].kind, "transaction");
});

// ---- Adding an item that is in the history ----

check("an item typed again leaves the history and takes its notes along", () => {
	const input = L(...FM, "- [ ] Milk", "- [ ] ", "", "## Completed", "- [x] milk", "    lactose free", "- [x] Bread");
	const r = pass(p, input, { cursor: 4, justLeft: 3 });
	assert.equal(r.text, L(...FM, "- [ ] Milk", "    lactose free", "- [ ] ", "", "## Completed", "- [x] Bread"));
	assert.equal(r.text.split("\n")[r.cursor.line], "- [ ] ");
});

check("the history heading goes when its last item is added back", () => {
	const input = L(...FM, "- [ ] Milk", "- [ ] ", "", "## Completed", "- [x] Milk");
	assert.equal(pass(p, input, { cursor: 4, justLeft: 3 }).text, L(...FM, "- [ ] Milk", "- [ ] "));
});

check("an item picked from autocomplete leaves the history with its notes", () => {
	const input = L(...FM, "- [ ] Bread", "- [ ] mi", "", "## Completed", "- [x] Milk", "    lactose free", "    - [x] 2 liters", "- [x] Tea");
	const editor = fakeEditor(input, 4, 8);
	p.applyCheckboxSuggestion(editor, 7, 4, "Milk");
	assert.equal(editor.getValue(), L(...FM, "- [ ] Bread", "- [ ] Milk", "    lactose free", "    - [x] 2 liters", "", "## Completed", "- [x] Tea"));
	assert.equal(editor.getCursor().line, 4);
});

// ---- Never act on text that is still being typed ----

check("the line the cursor is on is never compared", () => {
	const input = L(...FM, "- [ ] Milk", "", "## Completed", "- [x] Milk");
	const r = pass(p, input, { cursor: 3 });
	assert.equal(r.text, input);
	assert.equal(r.edits.length, 0);
});

check("part of a text never matches", () => {
	const input = L(...FM, "- [ ] Mil", "- [ ] Milk chocolate", "- [ ] ", "", "## Completed", "- [x] Milk");
	assert.equal(pass(p, input, { cursor: 5, justLeft: 4 }).text, input);
});

check("nothing is settled while autocomplete is open or a word is being composed", () => {
	const input = L(...FM, "- [ ] Milk", "- [ ] milk", "- [ ] ", "", "## Completed", "- [x] Milk");
	assert.equal(pass(p, input, { cursor: 5, justLeft: 4, settle: false }).text, input);
});

check("ticking still works while autocomplete is open", () => {
	const input = L(...FM, "- [x] Eggs", "- [ ] Mi");
	assert.equal(pass(p, input, { cursor: 4, settle: false }).text, L(...FM, "- [ ] Mi", "", "## Completed", "- [x] Eggs"));
});

// ---- Adding an item that is already on the list ----

const twice = L(...FM, "- [ ] Milk", "    2 liters", "- [ ] Eggs", "- [ ] milk", "- [ ] ");

check("the newly typed line stays and the older copy goes, notes kept", () => {
	const r = pass(p, twice, { cursor: 7, justLeft: 6 });
	assert.equal(r.text, L(...FM, "- [ ] Eggs", "- [ ] milk", "    2 liters", "- [ ] "));
	assert.deepEqual(r.notices, ["Merged with existing item: milk"]);
	assert.equal(r.text.split("\n")[r.cursor.line], "- [ ] ");
});

check("nothing is merged until the cursor has left the new line", () => {
	assert.equal(pass(p, twice, { cursor: 6 }).text, twice);
	assert.equal(pass(p, twice, { cursor: 7, justLeft: null }).text, twice);
});

check("an older copy the cursor is on is left alone", () => {
	assert.equal(pass(p, twice, { cursor: 3, justLeft: 6 }).text, twice);
	assert.equal(pass(p, twice, { cursor: 4, justLeft: 6 }).text, twice);
});

check("merging can be turned off in the settings", () => {
	const off = plugin({ shoppingMergeDuplicates: false });
	const r = pass(off, twice, { cursor: 7, justLeft: 6 });
	assert.equal(r.text, twice);
	assert.deepEqual(r.notices, []);
});

check("indented sub-items are never compared", () => {
	const input = L(...FM, "- [ ] Breakfast", "    - [ ] Milk", "- [ ] Milk", "- [ ] ", "", "## Completed", "- [x] Tea", "    - [x] Milk");
	assert.equal(pass(p, input, { cursor: 6, justLeft: 5 }).text, input);
});

// ---- The profile and the global settings ----

const everythingOff = { autoMove: false, readingViewAutoMove: false, sortOrder: "append", dateStamp: true, keepSubtasks: false, sortMethod: "in-place" };

check("a shopping list follows its own rules whatever the global settings say", () => {
	const settings = plugin(everythingOff).ctxFor(L(...FM, "- [ ] a")).settings;
	assert.deepEqual(
		[settings.autoMove, settings.readingViewAutoMove, settings.sortOrder, settings.dateStamp, settings.keepSubtasks, settings.sortMethod],
		[true, true, "prepend", false, true, "global"]
	);
	const input = L(...FM, "- [x] Milk", "    lactose free", "", "## Completed", "- [x] Bread");
	assert.equal(plugin(everythingOff).autoSortContent(input), L(...FM, "", "## Completed", "- [x] Milk", "    lactose free", "- [x] Bread"));
});

check("without the property a note keeps the global behavior", () => {
	const input = L("- [ ] Milk", "- [x] Eggs", "", "## Completed", "- [x] Milk", "- [x] eggs");
	const ordinary = plugin({ keepSubtasks: true });
	assert.equal(ordinary.ctxFor(input).settings.profile, null);
	assert.equal(ordinary.autoSortContent(input), L("- [ ] Milk", "", "## Completed", "- [x] Milk", "- [x] eggs", "- [x] Eggs"));
});

check("the property is only read from the top of the note, and only this value", () => {
	const settingsOf = (text) => p.ctxFor(text).settings.profile;
	assert.equal(settingsOf(L("---", "checksorted: shopping-list", "---", "- [ ] a")), "shopping-list");
	assert.equal(settingsOf(L("---", "tags: [x]", 'checksorted: "shopping-list"', "---")), "shopping-list");
	assert.equal(settingsOf(L("---", "checksorted: something-else", "---")), null);
	assert.equal(settingsOf(L("---", "checksorted: shopping-list")), null);
	assert.equal(settingsOf(L("Intro", "---", "checksorted: shopping-list", "---")), null);
	assert.equal(settingsOf(L("---", "title: x", "---", "", "checksorted: shopping-list")), null);
});

// ---- Reading view (a whole note, no cursor) ----

check("Reading view pass: tick, replace the older copy, and settle open items", () => {
	const input = L(...FM, "- [x] Milk", "- [ ] Bread", "", "## Completed", "- [x] bread", "- [x] milk", "- [x] Eggs");
	assert.equal(p.autoSortContent(input), L(...FM, "- [ ] Bread", "", "## Completed", "- [x] Milk", "- [x] Eggs"));
});

// ---- The "Remove duplicate items" command ----

check("remove duplicates: first open copy stays, open beats completed, first completed stays", () => {
	const input = L(...FM, "- [ ] Milk", "- [ ] Eggs", "- [ ] milk", "    2 liters", "", "## Completed", "- [x] Eggs", "- [x] Tea", "- [x] tea", "    green");
	const editor = fakeEditor(input, 0);
	notices.length = 0;
	p.removeDuplicateItems(editor);
	assert.equal(editor.getValue(), L(...FM, "- [ ] Milk", "    2 liters", "- [ ] Eggs", "", "## Completed", "- [x] Tea", "    green"));
	assert.deepEqual(notices, ["Removed 3 duplicate items."]);
});

check("remove duplicates only works in a shopping list", () => {
	const input = L("- [ ] Milk", "- [ ] milk");
	const editor = fakeEditor(input, 0);
	notices.length = 0;
	p.removeDuplicateItems(editor);
	assert.equal(editor.getValue(), input);
	assert.deepEqual(notices, ["This note is not a shopping list."]);
});

report("shopping");
