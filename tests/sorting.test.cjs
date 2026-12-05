// Behaviour of "Keep sub-tasks with their parent" and of how edits are written.
// Run after `npm run build`: node tests/sorting.test.cjs
const assert = require("node:assert/strict");
const { DEFAULT_SETTINGS, loadPlugin, run, check, report } = require("./helpers.cjs");

const L = (...lines) => lines.join("\n");
const plugin = (overrides = {}) =>
	loadPlugin("main.js", { ...DEFAULT_SETTINGS, keepSubtasks: true, ...overrides });
const p = plugin();

check("checked parent moves whole subtree, children completed, notes follow", () => {
	const input = L("- [ ] Buy milk", "- [x] Groceries", "    Note about shop", "    ![[list.png]]", "    - [ ] eggs", "    - [/] bread", "        - [ ] rye", "- [ ] Call mom");
	assert.equal(run(p, "move", input).text, L(
		"- [ ] Buy milk", "- [ ] Call mom", "", "## Completed",
		"- [x] Groceries", "    Note about shop", "    ![[list.png]]", "    - [x] eggs", "    - [x] bread", "        - [x] rye"));
});

check("checked child under open parent moves alone, dedented, with its notes", () => {
	const input = L("- [ ] Groceries", "    - [ ] eggs", "    - [x] bread", "        wholegrain", "    - [ ] milk");
	assert.equal(run(p, "move", input).text, L(
		"- [ ] Groceries", "    - [ ] eggs", "    - [ ] milk", "", "## Completed", "- [x] bread", "    wholegrain"));
});

check("unchecking a parent in completed returns its subtree reopened", () => {
	const input = L("- [ ] A", "", "## Completed", "- [ ] Groceries ✅ 2026-09-01", "    note", "    - [x] eggs ✅ 2026-09-01", "- [x] Done");
	assert.equal(run(p, "return", input).text, L(
		"- [ ] A", "- [ ] Groceries", "    note", "    - [ ] eggs", "", "## Completed", "- [x] Done"));
});

check("unchecking a child inside a completed parent returns only that child", () => {
	const input = L("- [ ] A", "", "## Completed", "- [x] Groceries", "    - [x] eggs", "    - [ ] bread", "        crusty");
	assert.equal(run(p, "return", input).text, L(
		"- [ ] A", "- [ ] bread", "    crusty", "", "## Completed", "- [x] Groceries", "    - [x] eggs"));
});

check("returning the last completed block drops the heading", () => {
	assert.equal(run(p, "return", L("- [ ] A", "", "## Completed", "- [ ] B", "    - [x] c")).text, L("- [ ] A", "- [ ] B", "    - [ ] c"));
});

check("date stamp only on the moved task itself", () => {
	assert.equal(run(plugin({ dateStamp: true }), "move", L("- [x] P", "    - [ ] c")).text,
		L("## Completed", "- [x] P ✅ 2026-09-28", "    - [x] c"));
});

check("prepend puts new blocks first", () => {
	assert.equal(run(plugin({ sortOrder: "prepend" }), "move", L("- [x] New", "    - [ ] c", "", "## Completed", "- [x] Old")).text,
		L("## Completed", "- [x] New", "    - [x] c", "- [x] Old"));
});

check("restore all keeps structure and reopens everything", () => {
	assert.equal(run(p, "restore", L("- [ ] A", "", "## Completed", "- [x] P ✅ 2026-09-01", "    note", "    - [x] c")).text,
		L("- [ ] A", "- [ ] P", "    note", "    - [ ] c"));
});

check("clear removes the completed area including sub-tasks", () => {
	assert.equal(run(p, "clear", L("- [ ] A", "", "## Completed", "- [x] P", "    - [x] c")).text, "- [ ] A");
});

check("cursor stays on its line when lines above move", () => {
	const r = run(p, "move", L("- [x] P", "    - [ ] c", "- [ ] typing here"), 2);
	assert.equal(r.text.split("\n")[r.cursor.line], "- [ ] typing here");
});

check("cursor in completed follows its line when a block returns", () => {
	const r = run(p, "return", L("- [ ] A", "", "## Completed", "- [ ] back", "    - [x] c", "- [x] stay"), 5);
	assert.equal(r.text.split("\n")[r.cursor.line], "- [x] stay");
});

check("Reading view pass: return then move on a whole note", () => {
	const out = p.autoSortContent(L("- [x] P", "    - [ ] c", "- [ ] A", "", "## Completed", "- [ ] R"));
	assert.equal(out, L("- [ ] A", "- [ ] R", "", "## Completed", "- [x] P", "    - [x] c"));
});

check("nothing to do leaves the note unchanged", () => {
	const input = L("- [ ] A", "    - [ ] b", "", "## Completed", "- [x] C");
	assert.equal(p.autoSortContent(input), input);
});

// ---- Autocomplete ----

check("a picked suggestion brings its notes along when sub-tasks are kept", () => {
	const { fakeEditor } = require("./helpers.cjs");
	const input = L("- [ ] A", "    - [ ] Milk", "        whole", "- [ ] B", "    - [ ] mi");
	const editor = fakeEditor(input, 4, 12);
	p.applyCheckboxSuggestion(editor, 1, 4, "Milk");
	assert.equal(editor.getValue(), L("- [ ] A", "- [ ] B", "    - [ ] Milk", "        whole"));
	assert.equal(editor.getCursor().line, 2);
});

check("a picked suggestion moves only its own line when sub-tasks are not kept", () => {
	const { fakeEditor } = require("./helpers.cjs");
	const input = L("- [ ] mi", "- [ ] Milk", "    whole");
	const editor = fakeEditor(input, 0, 8);
	plugin({ keepSubtasks: false }).applyCheckboxSuggestion(editor, 1, 0, "Milk");
	assert.equal(editor.getValue(), L("- [ ] Milk", "    whole"));
});

// ---- How changes are written to the editor (both modes) ----

for (const keepSubtasks of [false, true]) {
	const mode = keepSubtasks ? "keep sub-tasks" : "default";
	const q = plugin({ keepSubtasks });

	check(`[${mode}] only the changed lines are rewritten, in one step`, () => {
		const middle = Array.from({ length: 50 }, (_, i) => `- [ ] task ${i}`);
		// A move near the top plus the new Completed section at the bottom must not
		// touch the 50 lines in between (that is what keeps folds there intact).
		const input = L("- [x] done", ...middle, "", "# Notes", "folded text");
		const r = run(q, "move", input, 10, 4);
		assert.equal(r.edits.length, 1);
		assert.equal(r.edits[0].kind, "transaction");
		assert.ok(r.edits[0].removed + r.edits[0].inserted < 60, JSON.stringify(r.edits[0]));
		const untouchedFrom = "- [x] done\n".length;
		const untouchedTo = input.indexOf("folded text");
		for (const [from, to] of r.edits[0].ranges) {
			assert.ok(to <= untouchedFrom || from >= untouchedTo, `change ${from}-${to} touches unchanged lines`);
		}
	});

	check(`[${mode}] cursor keeps its column when its line stays put`, () => {
		const r = run(q, "move", L("- [x] done", "- [ ] typing here"), 1, 9);
		assert.deepEqual(r.cursor, { line: 0, ch: 9 });
	});

	check(`[${mode}] cursor goes to line end when its own line moved away`, () => {
		const r = run(q, "move", L("- [ ] a", "- [x] done", "- [ ] next"), 1, 3);
		assert.equal(r.text.split("\n")[r.cursor.line], "- [ ] next");
		assert.equal(r.cursor.ch, "- [ ] next".length);
	});

	check(`[${mode}] nothing to move writes nothing`, () => {
		const r = run(q, "moveSilent", L("- [ ] a", "- [ ] b"));
		assert.equal(r.edits.length, 0);
	});
}

check("line diff reproduces the target text exactly (random edits)", () => {
	const { fakeEditor } = require("./helpers.cjs");
	let seed = 7;
	const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
	const pool = ["- [ ] a", "- [x] b", "", "text", "    - [ ] c", "## Completed", "x", "  "];
	const randomText = () => Array.from({ length: Math.floor(rand() * 12) }, () => pool[Math.floor(rand() * pool.length)]).join("\n");
	for (let n = 0; n < 20000; n++) {
		const before = randomText() + (rand() < 0.3 ? "\n" : "");
		const after = rand() < 0.5 ? randomText() : before.split("\n").filter(() => rand() < 0.8).concat(rand() < 0.5 ? ["new"] : []).join("\n");
		const ed = fakeEditor(before);
		p.setValuePreservingScroll(ed, after, 0);
		assert.equal(ed.getValue(), after, JSON.stringify({ before, after }));
	}
});

// ---- In-place sorting ----

const inPlace = plugin({ sortMethod: "in-place", keepSubtasks: false });
const unsorted = L("- [x] done", "    - [ ] child", "- [ ] open", "", "- [x] other", "- [ ] last");
// The same sort with no cursor involved at all (as Reading view runs it).
const sortedList = inPlace.autoSortContent(unsorted);

check("in-place sort moves completed items below open ones", () => {
	assert.equal(sortedList, L("- [ ] open", "", "- [ ] last", "- [x] done", "    - [ ] child", "- [x] other"));
});

for (const [where, line, ch] of [["end of a task line", 2, 10], ["start of a task line", 0, 0], ["a blank line", 3, 0]]) {
	check(`in-place sort does not depend on the cursor (cursor at ${where})`, () => {
		const r = run(inPlace, "move", unsorted, line, ch);
		assert.equal(r.text, sortedList);
	});
}

check("in-place sort keeps the cursor on its line", () => {
	const r = run(inPlace, "move", unsorted, 2, 4);
	assert.deepEqual(r.cursor, { line: 0, ch: 4 });
});

report("sorting");
