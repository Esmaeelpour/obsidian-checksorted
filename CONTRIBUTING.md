# Contributing to CheckSorted

Thanks for your interest in improving CheckSorted! Bug reports, feature requests, and pull requests are all welcome.

## Reporting bugs and requesting features

Open an [issue](https://github.com/Esmaeelpour/obsidian-checksorted/issues) and include:

- What you did, what you expected, and what happened instead
- A small snippet of the note (the checkbox list) that reproduces it
- Your Obsidian version, platform (desktop/mobile, OS), and CheckSorted version
- Any errors from the developer console (`Ctrl+Shift+I` / `Cmd+Option+I`)

For feature requests, prefix the title with `[FR]` and describe the workflow you have in mind.

## Development setup

Requirements: [Node.js](https://nodejs.org/) (LTS) and npm.

```bash
git clone https://github.com/Esmaeelpour/obsidian-checksorted.git
cd obsidian-checksorted
npm install
```

- `npm run dev`: rebuilds `main.js` in watch mode (with inline source maps)
- `npm run build`: type-checks and builds a production `main.js`
- `npm run lint`: checks the source with the same rules the Obsidian community directory scans releases with
- `npm test`: runs the sorting tests against the built `main.js` (run `npm run build` first). They include a comparison against release 1.1.9 on thousands of random notes, which downloads that release's `main.js` once into `tests/.cache/`.

GitHub Actions runs lint, build and tests on every push and pull request, and again before publishing a release.

Styles are in `styles.css`. Source lives in `src/`:

- `main.ts`: the plugin itself. It registers everything with Obsidian and runs the commands on the editor.
- `engine/`: the sorting rules as plain text in, text out, with no Obsidian code, so they can be tested directly.
  - `completedArea.ts`: sorting with "Keep sub-tasks with their parent" on.
  - `legacy.ts`: the 1.1.x rules, used while that setting is off. This file is frozen: the comparison test checks it against release 1.1.9. The one intended difference is that text under the completed heading is no longer deleted, and the test allows exactly that.
  - `inPlace.ts`: the "In-place list sorting" method.
  - `list.ts`, `duplicates.ts`: the extra rules for shopping lists (each item kept once).
  - `stamp.ts`: completion dates on a task line: adding, finding and removing them without touching the rest of the line.
  - `lines.ts`, `heading.ts`, `diff.ts`, `autoSort.ts`, `suggestion.ts`, `context.ts`: shared helpers.
- `profile.ts`: what CheckSorted does in each note. The rules in the settings (lists of folders and notes that are off, on, or shopping lists) and, if a note has one, its `checksorted` property (`off`, `on` or `shopping-list`) resolve to a set of option values on top of the global settings. The only code specific to shopping lists is `engine/list.ts`.
- `editor/`: editor behavior (the delete button, date stamps, Ctrl/Cmd+click, folding the completed area, and writing changes back to the editor).
- `readingView.ts`: auto-move in Reading view.
- `suggest.ts`: task autocomplete.
- `settings.ts`, `settingsTab.ts`: the settings and their screen.

## Testing in Obsidian

Use a separate test vault rather than your everyday one.

1. Create the folder `<test-vault>/.obsidian/plugins/checksorted/`.
2. Copy (or symlink) `main.js`, `manifest.json`, and `styles.css` into it.
3. In Obsidian, enable **CheckSorted** under *Settings → Community plugins*.
4. After each rebuild, reload the plugin (toggle it off and on, or use the [Hot Reload](https://github.com/pjeby/hot-reload) plugin).

Please check your change in both **live preview** and **reading view**, and in a popout window if it touches editor or DOM behavior.

## Code guidelines

- Follow the style of the surrounding code (tabs, double quotes).
- Use `activeDocument` / an element's own `doc` instead of the global `document`, and register DOM events with `registerDomEvent` so they are cleaned up on unload and work in popout windows.
- Avoid `!important` in CSS; use more specific selectors or CSS variables.
- Keep `minAppVersion` in `manifest.json` in mind; APIs newer than it need a fallback.

## Pull requests

- Keep each PR focused on one change and describe what it does and how you tested it.
- Make sure `npm run lint`, `npm run build` and `npm test` pass.
- With the optional settings off, sorting must keep behaving exactly like before; the comparison test checks this.
- Don't bump the version or commit `main.js`; releases are cut by the maintainer.

## Releasing (maintainers)

```bash
npm version patch   # or minor / major
git push origin master --follow-tags
```

`npm version` updates `manifest.json` and `versions.json` and creates a tag without a `v` prefix (configured in `.npmrc`), which Obsidian requires. Pushing the tag triggers the GitHub Actions workflow that builds the plugin and publishes the release with `main.js`, `manifest.json`, and `styles.css`.

### Beta releases

Obsidian has no beta channel of its own. It offers everyone the version in `manifest.json` on the default branch, so a beta is published from another branch and installed by testers with the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin.

1. On the feature branch, set the version in `manifest.json`, `package.json` and `package-lock.json` to something like `1.3.0-beta.1`. Leave `versions.json` alone, and never put a beta version on `master`.
2. Commit, tag the commit with exactly that version, and push the branch and the tag.

The workflow publishes any tag containing a hyphen as a GitHub pre-release. Testers add `Esmaeelpour/obsidian-checksorted` in BRAT and get the beta; everyone else stays on the latest regular release.
