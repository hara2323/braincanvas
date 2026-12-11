---
name: braincanvas
description: Read and write BrainCanvas boards (JSON Canvas files in `.braincanvas/` folders). Use when the user mentions a board (盤面, ボード, キャンバス), BrainCanvas or a `.canvas` file, asks to put ideas, a discussion or a design onto a board, or asks to write a document from a board.
---

# BrainCanvas boards

BrainCanvas is a desktop canvas app that the user keeps open beside Claude Code. A board is a JSON Canvas 1.0 file. Work with it through three commands:

- `braincanvas outline <board file>`: read the board as text (frames, cards, lines and their ids).
- `braincanvas edit <board file>`: change the board with a batch of operations. The command decides every coordinate.
- `braincanvas shot <board file>`: see the board as pictures, drawn the way the app draws it.

Do not compute coordinates, and do not write scripts that rewrite the board. Edit the JSON yourself only when these commands are not available (see "Writing the JSON directly").

If the board is open in the app, your change shows up at once, and what you added or changed glows amber for a few seconds.

## Where boards are

- A board is `<folder>/.braincanvas/<board name>.canvas`. A repository can have many `.braincanvas/` folders, in any folder, each holding several boards.
- Find them with Glob `**/.braincanvas/*.canvas`. The app lists only files directly inside `.braincanvas/`, and skips `.git`, `node_modules` and `.claude`.
- `braincanvas [folder]` opens the app on a folder (default: the current folder). The user runs it; you do not need to.

## What a board holds

- **Card**: Markdown text (CommonMark plus GitHub's tables, task lists and strikethrough). A ` ```mermaid ` code block is drawn as a diagram. Raw HTML is shown as plain text, only `http`/`https` links are clickable, and images are not shown yet.
- **Frame**: a named box. What is inside a frame is decided by position, and frames can hold frames.
- **Line**: connects two cards or frames, with an optional label and arrows.
- **Color**: on cards, frames and lines: `"1"` red, `"2"` orange, `"3"` yellow, `"4"` green, `"5"` cyan, `"6"` purple, or `"#rrggbb"`.

The user often groups cards by frame, by color, by placement or by lines.

## Reading a board

```sh
braincanvas outline <board file> [--frame <frame name or id>] [--text]
```

- It prints the frames as a tree, each with its contents in reading order, then the lines. Positions are not shown. The output is in Japanese:
  - Frame: `枠「<name>」 <id>  縦 1 列`. The last word is the frame's arrangement: 縦 1 列 (column), 横 1 行 (row), 自由な置き方 (free-form) or 空 (empty).
  - Card: `<id>  <first line>  （ほか 2 行・色 赤）`: its id, its first non-empty line, and in brackets the number of other lines (ほか N 行) and its color.
  - Line: `<id>  <from> → <to>  「<label>」`.
  - At the end: nodes the app has not placed yet (まだ置かれていないノード), and 点検 (checks): cards that overlap (重なり) and nodes that stick out of a frame (はみ出し).
- `--text` prints the full text of every card. `--frame` prints one frame and what is inside it.
- Read the outline before you change anything, and take ids and first lines from it.

## Changing a board

Pass the operations on standard input, one JSON object per line, in a quoted heredoc:

```sh
braincanvas edit <board file> <<'EOF'
{"op": "frame", "label": "Open questions", "in": "Design", "key": "q"}
{"op": "put", "in": "q", "items": [{"text": "## Cache\nDo we cache results?", "key": "cache"}, "c3d4e5f60718293a"]}
{"op": "text", "id": "b2c3d4e5f6071829", "was": "## Retry", "text": "## Retry\nThree times, then give up"}
{"op": "delete", "id": "d4e5f60718293a4b", "was": "## Old idea"}
{"op": "line", "from": "cache", "to": "b2c3d4e5f6071829", "label": "depends on"}
EOF
```

This makes a frame "Open questions" inside the frame "Design", puts a new card and an existing card into it, rewrites one card, deletes another, and links the new card.

- Always use a quoted heredoc (`<<'EOF'`) and write line breaks inside text as `\n`. `echo` may turn `\n` into real line breaks and break the JSON. A JSON array of operations also works.
- The operations are applied in order, all or nothing. If one cannot be applied, nothing is written, and the error says which operation failed and why.
- `--dry-run` prints the result without writing.

| op | Fields (`?` = optional) | What it does |
|---|---|---|
| `frame` | `label?`, `in?`, position?, `color?`, `key?` | Creates an empty frame inside the frame `in` (omit `in` for the top level of the board) |
| `put` | `in?`, `items`, position? | Puts `items` into `in`, in the given order. A string moves an existing card or frame there (a frame moves with its contents). An object `{"text": ..., "color"?: ..., "key"?: ...}` creates a card |
| `delete` | `id`, `was?`, `contents?` | Deletes a card (`was` is required), a line or a frame. Deleting a frame keeps its contents where they are; `"contents": true` deletes them too. Lines attached to deleted nodes are deleted with them |
| `text` | `id`, `was`, `text` | Replaces the text of a card. The card's height follows the new text |
| `color` | `id`, `color` | Colors a card, frame or line. `null` removes the color |
| `rename` | `id`, `label` | Renames a frame. `""` removes the name |
| `line` | `from`, `to`, `label?`, `arrow?`, `color?`, `key?` | Adds a line. `arrow` is `"to"` (default), `"from"`, `"both"` or `"none"` |

- **Position**: `"at": "start"`, `"at": "end"` (the default), `"after": <ref>` or `"before": <ref>`. The thing named by `after` or `before` must be directly inside `in`.
- **Referring to things** (`id`, `in`, `after`, `before`, `from`, `to` and strings in `items`): an id from the outline, a `key` given earlier in the same batch, or the name of a frame when no other frame has that name. Refer to cards by id or key. A `key` is a temporary name that lives only inside the batch; the output tells you the id it got.
- **`was`**: the card's first line as the outline shows it. If it does not match, the card changed after you read it (the user may be editing it), and nothing is written. Read the outline again.

You never give coordinates. The command keeps each frame's arrangement:

- In a column, things stack top to bottom in the order you give; in a row, left to right. Empty frames and new frames are columns.
- In a free-form frame and at the top level of the board, what is there stays put and new things go below it. The position you give is ignored there.
- Only what comes after a change shifts, by the amount that grew or shrank, and frames grow and shrink to fit. Gaps and margins stay as they were.
- A new card is 260 wide, and its height is measured from its content as the app draws it.

The output says whether it wrote, how many things changed, the items it created (`<id>  <kind and name>  key: <key>`), the outline of each top-level frame you touched, and 点検: overlaps or nodes sticking out of a frame that this change created. Problems that existed before are only counted. If a new problem appears, look with `braincanvas shot` and tell the user.

Make one batch for one change the user asked for (for example, a frame with its cards and lines). After a large change, take a picture before you report.

## Seeing a board

The outline does not show colors at a glance, placement or how cramped things look. To see the board as the app draws it, take pictures:

```sh
braincanvas shot <board file> [--frame <frame name or id>] [--out <folder>]
```

- It draws the board with the app's own rendering (cards, frames, lines, colors, Mermaid) without opening a window, writes PNGs into a new folder under `--out` (default: the OS temp folder), and prints one line per image: its path, what it shows, its size and an estimate of its image tokens. Pass your scratchpad as `--out`, then open the images with Read.
- It reads the file, not the app: text the user is still typing is not shown, and nodes the app has not placed yet are left out and counted in the output.
- A board that fits in one image (at 0.5×) comes as one picture. A larger board comes as an overview (scaled down: layout, colors and lines; small text may be unreadable), one image per outermost frame (0.5×, readable) and one for the cards outside frames. Frames are not cut: a frame too large for one image is split into its inner frames, and one without inner frames into a grid.
- Read the single image or the overview first, then only the frame images you need. `--frame` takes one frame.
- Take pictures:
  - when the user says they arranged, grouped or colored things, or asks whether you can see the board;
  - after you add many cards or move things, before you report, to check that the result is tidy and nothing overlaps;
  - when the user says the board looks messy or wrong.
- Pictures show neither ids nor exact text. Use the outline for anything you will change.

## Creating a board

- Write `<folder>/.braincanvas/<name>.canvas` containing `{ "nodes": [], "edges": [] }` with 2-space indentation, creating `.braincanvas/` if it is missing, then add the content with `braincanvas edit`. If it is not obvious which folder the board belongs in, ask.
- The app does not watch for new boards. Tell the user to press ↻ (読み直す) at the top of the board list to see it.

## Finding what the user points at

The user names things by frame name or card heading. Look for them in the outline: frame names, and the first lines of cards. `--frame <name>` narrows the outline to one frame, and `--text` shows whole cards. To see how they are laid out, take `braincanvas shot <board file> --frame <frame name>`.

## Undo and safety

The app's ⌘Z undoes only the user's own edits, not yours, and there is no version history yet. Before deleting or rewriting existing cards, frames or lines, confirm with the user.

## Writing a document from a board

Read `braincanvas outline <board file> --text`: cards are Markdown, frames give the grouping, and lines (with labels) give the relations. Take pictures too, so that grouping by color or placement is not missed.

## Writing the JSON directly

Only when the commands are not available (for example, `braincanvas` is not installed), read and edit the file itself:

```json
{
  "nodes": [
    { "id": "a1b2c3d4e5f60718", "type": "group", "label": "Open questions" },
    { "id": "b2c3d4e5f6071829", "type": "text", "text": "## Cache\nDo we cache results?", "frame": "a1b2c3d4e5f60718" },
    { "id": "c3d4e5f60718293a", "type": "text", "text": "Measure the hit rate first", "color": "4" }
  ],
  "edges": [
    { "id": "d4e5f60718293a4b", "fromNode": "c3d4e5f60718293a", "toNode": "b2c3d4e5f6071829", "label": "answers" }
  ]
}
```

| Element | How to write it |
|---|---|
| Card | Node with `"type": "text"` and `"text"`: Markdown |
| Frame | Node with `"type": "group"` and `"label"`: its name. What is inside a frame is decided by position (a node whose box lies inside the frame's box), not by a field |
| Line | Entry in `edges` with `fromNode`, `toNode` and an optional `label`. `toEnd` defaults to `"arrow"` and `fromEnd` to `"none"`: write `"toEnd": "none"` for a plain line, `"fromEnd": "arrow"` for arrows at both ends |
| Color | `"color"` on cards, frames and lines |
| id | 16 lowercase hex characters, unique within the board |

Rules:

1. Re-read the file right before you write, and change only what you mean to change (Edit, not a full rewrite). The user may be editing the same board in the app.
2. Leave out `x`, `y`, `width` and `height` for new cards and frames. The app places a new card next to the card it is linked to (otherwise in free space), sizes it from its content, and writes the values back. Do not move existing cards unless asked.
3. Write a new card and the lines that connect it in the same write. If the card arrives first, the app places it as an unconnected card.
4. To put a card in a frame, give the card `"frame": "<frame id>"`. The app places it in free space inside the frame (growing the frame downward when full) and removes the field. Only cards can go in frames this way.
5. A new frame without a size is sized to fit the cards that name it in `"frame"`. Write the frame and its cards in the same write.
6. Append new cards to the end of `nodes`, and put new frames right after the last existing frame. The order of `nodes` is the stacking order, and frames always stay below cards.
7. Do not write `fromSide` or `toSide`; the app picks the sides of a line. Both ends of a line must be ids of existing nodes, so when you delete a node, delete its lines too.
