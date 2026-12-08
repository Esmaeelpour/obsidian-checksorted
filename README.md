# CheckSorted

An [Obsidian](https://obsidian.md) plugin that keeps your checkbox lists tidy; completed items move into a dedicated section at the bottom of your note, and typing, completing, and deleting tasks all get out of your way.

![CheckSorted](docs/img/hero.png)


## Features

#### Move tasks where they belong

Check a task and it slips into a **Completed** section at the foot of your note. Do it on demand from the command palette or ribbon, or turn on **auto-move** and watch each task leave the instant you tick it. Uncheck something by mistake? It quietly returns to your active list on its own.

![Completed tasks moved into their own section](docs/img/move.png)

#### Keep sub-tasks with their parent

Turn on **Keep sub-tasks with their parent** and a task travels with everything indented under it: sub-tasks, notes, links and images. Check a parent and its whole group moves down, sub-tasks marked done too; uncheck it and the group comes back, reopened. Check a single sub-task while its parent is still open and just that sub-task moves.

```markdown
- [ ] Buy milk
- [x] Groceries
    Shop closes at 8
    - [ ] eggs
    - [ ] bread
```

becomes

```markdown
- [ ] Buy milk

## Completed
- [x] Groceries
    Shop closes at 8
    - [x] eggs
    - [x] bread
```

#### Works in Reading view too

Turn on **Auto-move in Reading view** and ticking a box while reading a note sorts it just like in the editor.

#### Shopping lists you reuse

Turn a note into a shopping list and it works like a list you keep coming back to, for groceries, packing or errands. Tick an item and it drops into a folded history at the bottom, newest first. Need it again? Start typing and autocomplete offers it from the history; pick it and it is back on the list. Every item is kept only once, so the history never fills up with ten copies of "Milk".

```markdown
- [ ] Eggs
- [ ] Bread

## Completed
- [x] Milk
    lactose free
- [x] Coffee
```

- **Start one** with the command **Create shopping list**, or turn the current note into one with **Toggle shopping list for current note**. Both add the note to the shopping lists in **Settings → Shopping lists**, and nothing is written into the note. There you can also list a whole folder, so every note in it is a shopping list. Take a note off the list, or run the toggle again, and it behaves like any other note.
- **The history stays folded** so you only see what is left to get. Click the arrow next to the heading to look inside.
- **Notes travel with their item.** Anything indented under an item comes back with it.
- **No duplicates.** Add an item that is already on the list and the line you just typed stays while the older one goes (you can turn this off). Nothing happens to a line while you are still typing it.
- **Made for the store.** Ticking works in Reading view on a phone, and these notes always sort themselves, whatever your other settings are.

The note stays plain Markdown: without CheckSorted it is simply a task list with a Completed heading. If you prefer the choice to travel with the note, the property `checksorted: shopping-list` does the same and wins over the settings.

#### On or off, per note and per folder

CheckSorted works everywhere by default, and you decide where it should not.

- **One note:** right-click it and choose **Turn CheckSorted off for this note**, or run the command **Turn on or off for current note**. In that note nothing is sorted, suggested or added to the editor. Your choice is kept in CheckSorted's settings, so nothing is written into the note.
- **A folder:** right-click it and choose **Turn CheckSorted off in this folder**. Every note inside is then left alone, at any depth. A folder inside it can be turned back on the same way, and the closest folder decides.
- **See and edit your choices:** **Settings → Notes and folders** lists every folder and note that is turned off, and you can add or remove them there.
- **Only a few places:** on the same page, turn off the whole vault and list the folders and notes where CheckSorted should work.
- **The most specific rule wins:** a note's own `checksorted` property first, then a rule for that note, then the closest listed folder. The property is optional: add `checksorted: off` or `checksorted: on` to a note yourself if you want the choice to travel with the note.

The lists follow your folders and notes when you rename or move them in Obsidian. If you sync your Obsidian settings between devices, a choice made on one device applies on the others as soon as the settings arrive, with no need to reload the plugin.

Kanban boards and Excalidraw drawings are other plugins' data stored as Markdown, so CheckSorted always leaves them alone.

#### Works alongside other task plugins

CheckSorted moves lines and leaves the rest to you and your other plugins.

- **Everything on the line is kept.** Tags, block IDs, due dates and other fields from plugins such as Tasks or Dataview travel with the task. A date stamp is added in front of a block ID, so links to the block keep working, and unticking removes only the stamp.
- **Dates from other plugins, where you want them gone.** Tasks and Task Genius can add a date like `✅ 2026-01-31` when you tick an item. In **Settings → Notes and folders**, list the folders or notes where CheckSorted should take that date off as it moves the item, or add the whole vault. Shopping lists always do this.
- **One popup at a time.** CheckSorted only opens its autocomplete when it has a matching task to offer, so the Tasks plugin's own menu still appears on task lines. If Tasks was enabled before CheckSorted, Tasks answers first on every task line; that order is decided by Obsidian.
- **Sync is left alone.** When a note changes on disk, because another device synced it or another app wrote it, CheckSorted does not sort it again. The device where you ticked the box has already done that.
- **Nothing under the completed heading is deleted** by a move: notes, cancelled tasks and later headings stay where they are.

Only `[x]` items are moved. Tasks with other statuses, such as cancelled `[-]`, stay in place.

#### Sync both ways in one click

The sidebar ribbon runs a full pass: completed tasks move down, anything you un-ticked moves back up, and leftover empty checkboxes are swept away; so neither list ever drifts out of sync.

#### Autocomplete tasks as you type

Start typing in a checkbox and CheckSorted suggests matching tasks from anywhere in the note, done or not. Pick one and that task hops onto the line you're typing, with its original copy removed, so duplicates collapse into a single entry. The task lands in the state of the line you're typing: type into an unchecked box and an archived task comes back active; type into a checked box and an open task is marked done; all in one keystroke.

![Task autocomplete suggesting matching checkboxes](docs/img/autocomplete.png)

#### Delete a task in one click

Hover a checkbox line in the editor and a **×** appears on the right, just like Google Keep. Click it to remove that task; no selecting, no backspacing. Phones and tablets have no hover, so turn on **Show delete button on touch screens** to keep the × visible there.

![Click-to-delete button on a checkbox line](docs/img/delete.png)

#### Tidy up in bulk

- **Restore all** — pull every archived task back into the active list at once
- **Clear** — delete the completed section and everything in it in a single step

#### Shape it to your workflow

- **Custom heading** — name the archive section and pick its level, H1 through H6
- **Completion dates** — stamp each finished task with a date like `✅ 2026-06-19`, in any [Moment.js](https://momentjs.com/docs/#/displaying/format/) format
- **Newest first or last**  add completed items to the top or bottom of the archive
- **Status bar toggle** — flip auto-move on or off and read its state (`✓` / `✗`) at a glance

---

## Usage

### Commands

All commands are available via the Command Palette (`Ctrl/Cmd + P`):

| Command | Description |
|---|---|
| **Move completed items to completed area** | Moves all `- [x]` items from your note body into the completed section |
| **Restore all items from completed area** | Unchecks all items and moves them back to the note body |
| **Clear completed area** | Deletes the completed section and all items in it |
| **Create shopping list** | Creates a new note set up as a shopping list |
| **Toggle shopping list for current note** | Turns the current note into a shopping list, or back into an ordinary note |
| **Remove duplicate items** | In a shopping list, merges items that appear more than once |
| **Turn on or off for current note** | Turns CheckSorted off for the current note, or back on |

You can assign custom hotkeys to any of these in **Settings → Hotkeys**.

### Ribbon icon

Clicking the CheckSorted ribbon icon in the left sidebar runs a **full sync** in one step:

1. Any unchecked `- [ ]` items left in the completed area are returned to the main list (and stray empty checkboxes are cleared).
2. All checked `- [x]` items in the note body are moved into the completed area.

### Example

Before running Move:

```markdown
- [ ] Write proposal
- [x] Research topic
- [ ] Schedule meeting
- [x] Review notes
```

After running Move:

```markdown
- [ ] Write proposal
- [ ] Schedule meeting

## Completed
- [x] Research topic
- [x] Review notes
```

Unchecking an item in the completed area automatically returns it to the main list.

---

## Settings

| Setting | Default | Description |
|---|---|---|
| Sort method | Global completed area | Move completed items into one completed section at the bottom of the note, or sort each list in place so completed items sink below open ones |
| Header level | H2 | Heading level for the completed section |
| Header name | `Completed` | Text of the completed section heading |
| Show ribbon icon | On | Display the trigger icon in the left sidebar |
| Show status bar toggle | On | Show `CheckSorted ✓ / ✗` in the bottom status bar — click to toggle auto-move |
| Keep sub-tasks with their parent | Off | Move a task together with its sub-tasks and indented notes; checking a parent completes its sub-tasks, unchecking brings the group back |
| Auto-move on complete | On | Automatically move items to the completed area when checked |
| Auto-move in Reading view | Off | Also move items when a checkbox is ticked in Reading view |
| Show delete button | On | Show a × on the right of each checkbox line in the editor; click it to delete that task |
| Show delete button on touch screens | Off | Keep the × visible on phones and tablets, which have no hover |
| Task autocomplete | On | Suggest matching tasks while typing in a checkbox; selecting one moves it to the line you're typing |
| Date stamp | Off | Append `✅ <date>` when items are moved |
| Date format | `YYYY-MM-DD` | [Moment.js](https://momentjs.com/docs/#/displaying/format/) format for the stamp |
| New items order | Append | Add new completed items at the bottom or top of the section |
| Merge duplicate items | On | In shopping lists: when you add an item that is already on the list, keep the new line and remove the older one |
| These folders and notes are shopping lists | None | The notes, and folders of notes, that follow the shopping list rules |
| Remove completion dates in these folders and notes | Nowhere | Where CheckSorted takes off a completion date that another plugin added to a ticked item |

Shopping lists follow their own rules for some of these: auto-move is always on (also in Reading view), new items go to the top of the history, sub-tasks and notes stay with their item, and no date stamp is added.

---

## Installation

### From Community Plugins

1. Open **Settings → Community Plugins** and click **Browse**
2. Search for **CheckSorted**
3. Click **Install**, then **Enable**

Requires Obsidian 1.13 or later. Older versions of Obsidian are offered CheckSorted 1.1.7, the last release that supports them.

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/Esmaeelpour/obsidian-checksorted/releases)
2. Copy all three files into your vault at `.obsidian/plugins/checksorted/`
3. Reload Obsidian and enable **CheckSorted** in **Settings → Community Plugins**

---

## Credits

Inspired by [obsidian-completed-area](https://github.com/DahaWong/obsidian-completed-area) by [DahaWong](https://github.com/DahaWong).

---

## License

MIT
