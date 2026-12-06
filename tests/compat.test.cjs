// Living alongside other plugins: what is on a task line is kept, dates other
// plugins add can be removed where the user asks for it, and text under the
// completed heading is never deleted by a move.
// Run after `npm run build`: node tests/compat.test.cjs
const assert = require("node:assert/strict");
const { DEFAULT_SETTINGS, loadPlugin, run, check, report } = require("./helpers.cjs");

const L = (...lines) => lines.join("\n");
const TODAY = "2026-09-28"; // what the mocked clock in helpers.cjs returns

// The three sets of sorting rules.
const RULES = {
	"1.1.x rules": {},
	"sub-tasks kept": { keepSubtasks: true },
	"in-place": { sortMethod: "in-place" },
};
const plugin = (settings) => loadPlugin("main.js", { ...DEFAULT_SETTINGS, ...settings });

// ---- Date stamps leave the rest of the line alone ----

for (const [name, rules] of Object.entries(RULES)) {
	check(`${name}: the stamp goes in front of a block id`, () => {
		const out = run(plugin({ ...rules, dateStamp: true }), "move", L("- [ ] a", "- [x] b ^abc-1")).text;
		assert.ok(out.includes(`- [x] b ✅ ${TODAY} ^abc-1`), out);
	});

	check(`${name}: no stamp when the line already has a completion date`, () => {
		const p = plugin({ ...rules, dateStamp: true });
		for (const done of ["- [x] b ✅ 2026-01-01", "- [x] b [completion:: 2026-01-01]", "- [x] b (completion:: 2026-01-01)"]) {
			const out = run(p, "move", L("- [ ] a", done)).text;
			assert.ok(out.includes(done), out);
			assert.ok(!out.includes(TODAY), out);
		}
	});

	check(`${name}: restoring removes the stamp and nothing else`, () => {
		const note =
			name === "in-place"
				? L("- [ ] a", "- [x] b ✅ 2026-01-01 #errand ^abc")
				: L("- [ ] a", "", "## Completed", "- [x] b ✅ 2026-01-01 #errand ^abc");
		const out = run(plugin(rules), "restore", note).text;
		assert.ok(out.includes("- [ ] b #errand ^abc"), out);
	});
}

for (const [name, rules] of Object.entries({ "1.1.x rules": {}, "sub-tasks kept": { keepSubtasks: true } })) {
	check(`${name}: unticking in the completed area removes the stamp and nothing else`, () => {
		const cases = [
			["- [ ] b ✅ 2026-01-01", "- [ ] b"],
			["- [ ] b ✅ 2026-01-01 ^abc", "- [ ] b ^abc"],
			["- [ ] b ✅ 2026-01-01 #errand", "- [ ] b #errand"],
			["- [ ] b ✅ 2026-01-01 📅 2026-02-02", "- [ ] b 📅 2026-02-02"],
			["- [ ] b 📅 2026-02-02 ✅ 2026-01-01", "- [ ] b 📅 2026-02-02"],
			["- [ ] b ✅ Jan 1, 2026 3:04 pm", "- [ ] b"],
		];
		for (const [unticked, expected] of cases) {
			const out = run(plugin(rules), "return", L("- [ ] a", "", "## Completed", unticked, "- [x] c")).text;
			assert.equal(out, L("- [ ] a", expected, "", "## Completed", "- [x] c"), unticked);
		}
	});
}

// ---- Removing dates other plugins add ----

const DATED = L("- [ ] Carrot", "- [x] Yogurt ✅ 2026-12-06");
const CLEAN = L("- [ ] Carrot", "", "## Completed", "- [x] Yogurt");
const KEPT = L("- [ ] Carrot", "", "## Completed", "- [x] Yogurt ✅ 2026-12-06");

check("by default a date another plugin added is left on the line", () => {
	for (const rules of Object.values(RULES)) {
		const out = plugin(rules).autoSortContent(DATED, "Life/Groceries.md");
		assert.ok(out.includes("- [x] Yogurt ✅ 2026-12-06"), out);
	}
});

check("in a listed note the date is removed when the item moves", () => {
	const p = plugin({ removeDatesIn: ["Life/Groceries.md"] });
	assert.equal(p.autoSortContent(DATED, "Life/Groceries.md"), CLEAN);
	assert.equal(p.autoSortContent(DATED, "Life/Other.md"), KEPT);
	assert.equal(p.autoSortContent(DATED), KEPT);
});

check("a listed folder covers every note in it, and the whole vault every note", () => {
	const folder = plugin({ removeDatesIn: ["Life"] });
	assert.equal(folder.autoSortContent(DATED, "Life/Groceries.md"), CLEAN);
	assert.equal(folder.autoSortContent(DATED, "Life/Lists/Deep.md"), CLEAN);
	assert.equal(folder.autoSortContent(DATED, "Lifestyle/a.md"), KEPT);
	assert.equal(plugin({ removeDatesIn: ["/"] }).autoSortContent(DATED, "Anywhere/a.md"), CLEAN);
});

check("every set of rules removes it", () => {
	for (const [name, rules] of Object.entries(RULES)) {
		const out = plugin({ ...rules, removeDatesIn: ["/"] }).autoSortContent(DATED, "a.md");
		assert.ok(out.includes("- [x] Yogurt") && !out.includes("✅"), `${name}: ${out}`);
	}
});

check("Dataview-style dates go too, and the rest of the line stays", () => {
	const p = plugin({ removeDatesIn: ["/"] });
	const sorted = (line) => p.autoSortContent(L("- [ ] a", line), "a.md").split("\n").pop();
	assert.equal(sorted("- [x] b [completion:: 2026-12-06]"), "- [x] b");
	assert.equal(sorted("- [x] b (completion:: 2026-12-06)"), "- [x] b");
	assert.equal(sorted("- [x] b ✅ 2026-12-06 ^abc"), "- [x] b ^abc");
	assert.equal(sorted("- [x] b #errand ✅ 2026-12-06"), "- [x] b #errand");
	assert.equal(sorted("- [x] b 📅 2026-12-01 ✅ 2026-12-06 [priority:: high]"), "- [x] b 📅 2026-12-01 [priority:: high]");
});

check("it does nothing while CheckSorted's own date stamp is on", () => {
	const p = plugin({ removeDatesIn: ["/"], dateStamp: true });
	assert.equal(p.autoSortContent(DATED, "a.md"), KEPT);
	const fresh = p.autoSortContent(L("- [ ] Carrot", "- [x] Yogurt"), "a.md");
	assert.equal(fresh, L("- [ ] Carrot", "", "## Completed", `- [x] Yogurt ✅ ${TODAY}`));
});

check("shopping lists always remove it, and off notes never change", () => {
	const p = plugin({});
	const list = L("---", "checksorted: shopping-list", "---", "- [ ] Carrot", "- [x] Yogurt ✅ 2026-12-06");
	assert.equal(p.autoSortContent(list, "a.md"), L("---", "checksorted: shopping-list", "---", "- [ ] Carrot", "", "## Completed", "- [x] Yogurt"));
	const off = L("---", "checksorted: off", "---", "- [x] Yogurt ✅ 2026-12-06");
	assert.equal(plugin({ removeDatesIn: ["/"] }).autoSortContent(off, "a.md"), off);
});

check("a checked sub-task that moves with its parent loses its date too", () => {
	const p = plugin({ keepSubtasks: true, removeDatesIn: ["/"] });
	const out = p.autoSortContent(L("- [x] Parent ✅ 2026-12-06", "    - [x] child ✅ 2026-12-05", "    a note ✅ kept"), "a.md");
	assert.equal(out, L("## Completed", "- [x] Parent", "    - [x] child", "    a note ✅ kept"));
});

// ---- Text under the completed heading is kept (1.1.x rules) ----

check("a move keeps notes, cancelled tasks and headings under Completed", () => {
	const note = L("- [ ] a", "- [x] b", "", "## Completed", "- [x] old", "A note about old", "- [-] cancelled", "", "## Next section", "Some text");
	const out = run(plugin({}), "move", note).text;
	assert.equal(out, L("- [ ] a", "", "## Completed", "- [x] old", "A note about old", "- [-] cancelled", "", "## Next section", "Some text", "- [x] b"));
});

check("with newest first, new items go above what is there", () => {
	const note = L("- [x] b", "", "## Completed", "- [x] old", "A note");
	const out = run(plugin({ sortOrder: "prepend" }), "move", note).text;
	assert.equal(out, L("## Completed", "- [x] b", "- [x] old", "A note"));
});

check("without other text under Completed the result is as it always was", () => {
	const note = L("- [ ] a", "- [x] b", "", "## Completed", "", "- [x] old", "- [x] older", "- [x] ", "");
	const out = run(plugin({}), "move", note).text;
	assert.equal(out, L("- [ ] a", "", "## Completed", "- [x] old", "- [x] older", "- [x] b"));
});

check("\"Restore all\" brings the other text back with the tasks", () => {
	const note = L("- [ ] a", "", "## Completed", "- [x] old ✅ 2026-01-01", "A note about old", "- [-] cancelled");
	const out = run(plugin({}), "restore", note).text;
	assert.equal(out, L("- [ ] a", "- [ ] old", "A note about old", "- [-] cancelled"));
});

check("Reading view sorting keeps it as well", () => {
	const note = L("- [x] b", "", "## Completed", "- [x] old", "A note");
	assert.equal(plugin({}).autoSortContent(note, "a.md"), L("## Completed", "- [x] old", "A note", "- [x] b"));
});

report("compat");
