import { defineConfig } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

// The same rules the Obsidian community directory scans releases with.
export default defineConfig([
	{ ignores: ["main.js", "node_modules/**", "tests/**", "*.mjs"] },
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: { projectService: { allowDefaultProject: ["eslint.config.*"] } },
		},
		rules: {
			// Not in the recommended set, but the directory scan fails a release on it.
			"obsidianmd/no-unsupported-api": "error",
			"obsidianmd/ui/sentence-case": [
				"warn",
				{ brands: ["CheckSorted", "Obsidian", "Markdown", "Moment.js"], acronyms: ["H1", "H6"] },
			],
		},
	},
]);
