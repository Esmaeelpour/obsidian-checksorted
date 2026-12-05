import { MarkdownView, TFile } from "obsidian";
import type CheckSortedPlugin from "./main";
import { onEveryDocument } from "./windows";

// Auto-move for Reading view. Ticking a checkbox there rewrites the file rather
// than going through an editor, so remember which file was clicked and sort it
// once that write lands.
export function registerReadingViewAutoMove(plugin: CheckSortedPlugin): void {
	// Files whose checkbox was just toggled in Reading view, with the click time.
	const pendingToggles = new Map<string, number>();
	// A note's profile can turn this on even when it is off globally.
	const enabledFor = (file: TFile) => {
		const settings = plugin.settingsForFile(file);
		return settings.autoMove && settings.readingViewAutoMove;
	};

	onEveryDocument(plugin, (doc) => {
		plugin.registerDomEvent(doc, "click", (evt: MouseEvent) => {
			if (evt.ctrlKey || evt.metaKey) return;
			const target = evt.target as HTMLElement | null;
			if (!target?.matches?.(".markdown-preview-view input.task-list-item-checkbox")) return;

			plugin.app.workspace.iterateAllLeaves((leaf) => {
				const view = leaf.view;
				if (!(view instanceof MarkdownView) || view.getMode() !== "preview" || !view.file) return;
				if (view.containerEl.contains(target) && enabledFor(view.file)) {
					pendingToggles.set(view.file.path, Date.now());
				}
			});
		});
	});

	plugin.registerEvent(
		plugin.app.vault.on("modify", (file) => {
			if (!(file instanceof TFile)) return;
			const clickedAt = pendingToggles.get(file.path);
			if (clickedAt === undefined) return;
			pendingToggles.delete(file.path);
			if (Date.now() - clickedAt > 5000 || !enabledFor(file)) return;
			void sortFile(plugin, file);
		})
	);
}

async function sortFile(plugin: CheckSortedPlugin, file: TFile): Promise<void> {
	await plugin.app.vault.process(file, (data) => {
		const crlf = data.includes("\r\n");
		const content = crlf ? data.replace(/\r\n/g, "\n") : data;
		const sorted = plugin.autoSortContent(content, file.path);
		return crlf ? sorted.replace(/\n/g, "\r\n") : sorted;
	});
}
