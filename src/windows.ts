import type { Plugin } from "obsidian";

// Runs `register` for the main window, any popout windows already open, and
// any opened later, so document-level listeners work in all of them.
export function onEveryDocument(plugin: Plugin, register: (doc: Document) => void): void {
	const docs = new Set<Document>([plugin.app.workspace.containerEl.doc]);
	plugin.app.workspace.iterateAllLeaves((leaf) => docs.add(leaf.view.containerEl.doc));
	docs.forEach(register);
	plugin.registerEvent(plugin.app.workspace.on("window-open", (win) => register(win.doc)));
}
