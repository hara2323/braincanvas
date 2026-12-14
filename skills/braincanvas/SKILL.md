---
name: braincanvas
description: Read and write BrainCanvas boards (JSON Canvas files in `.braincanvas/` folders). Use when the user mentions a board (盤面, ボード, キャンバス), BrainCanvas or a `.canvas` file, asks to put ideas, a discussion or a design onto a board, or asks to write a document from a board.
---

# BrainCanvas boards

BrainCanvas is a desktop canvas app that the user keeps open beside Claude Code. A board is a JSON Canvas 1.0 file. Work with it through three commands:

- `braincanvas outline <board file>`: read the board as text (frames, cards, lines and their ids).
- `braincanvas edit <board file>`: change the board with a batch of operations. The command decides every coordinate.
- `braincanvas shot <board file>`: see the board as pictures, drawn the way the app draws it.

Each command prints its current usage with `--help` (for `edit`: every operation, field and position, with an example). This skill may be an older copy loaded at the start of a long conversation: if it and `--help` disagree, follow `--help`.

Do not compute coordinates, and do not write scripts that rewrite the board. Edit the JSON yourself only when these commands are not available (see "Writing the JSON directly").

If the board is open in the app, your change shows up at once, and what you added or changed glows amber for a few seconds.

## Where boards are

- A board is `<folder>/.braincanvas/<board name>.canvas`. A repository can have many `.braincanvas/` folders, in any folder, each holding several boards.
- Find them with Glob `**/.braincanvas/*.canvas`. The app lists only files directly inside `.braincanvas/`, and skips `.git`, `node_modules` and `.claude`.
- `braincanvas [folder]` opens the app on a folder (default: the current folder). The user runs it; you do not need to.

## What a board holds

- **Card**: Markdown text (CommonMark plus GitHub's tables, task lists and strikethrough). A ` ```mermaid ` code block is drawn as a diagram. Raw HTML is shown as plain text, only `http`/`https` links are clickable, and images are not shown yet.
- **Frame**: a named box. What is inside a frame is decided by position, and frames can hold frames. A frame can carry layout values that arrange what is inside it (see "Layout values").
- **Line**: connects two cards or frames, with an optional label and arrows.
- **Color**: on cards, frames and lines: `"1"` red, `"2"` orange, `"3"` yellow, `"4"` green, `"5"` cyan, `"6"` purple, or `"#rrggbb"`.

The user often groups cards by frame, by color, by placement or by lines.

## Reading a board

```sh
braincanvas outline <board file> [--frame <frame name or id>] [--text]
```

- It prints the frames as a tree, each with its contents in reading order, then the lines. Positions are not shown. The output is in Japanese:
  - Frame: `枠「<name>」 <id>  縦 1 列`. The last word is the frame's arrangement: 縦 1 列 (column), 横 1 行 (row), 自由な置き方 (free-form) or 空 (empty). A frame with layout values shows them instead: `縦 1 列・間隔 40・余白 40` (arrangement, gap, margin; `格子 2 列` is a grid with 2 columns; `列ごとに積む 2 列` is stacks with 2 columns, and its contents are listed under `1 列目（3）`, `2 列目（空）` and so on, one heading per column with its count; `・中の枠の高さをそろえる`, `・中の枠の幅をそろえる` or `・中の枠の幅と高さをそろえる` when stretch is on; `・空` if empty). `自由な置き方（値）` is a frame set to free-form on purpose.
  - Card: `<id>  <first line>  （ほか 2 行・色 赤）`: its id, its first non-empty line, and in brackets the number of other lines (ほか N 行) and its color.
  - Line: `<id>  <from> → <to>  「<label>」`.
  - At the end: nodes the app has not placed yet (まだ置かれていないノード), frames whose layout values cannot be read (並べ方（layout）が読めない枠: they are arranged as frames without values, and edit keeps the unreadable value in the file; write a new one with the `layout` op to fix it), and 点検 (checks): cards that overlap (重なり) and nodes that stick out of a frame (はみ出し).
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
- `--shot` also takes pictures of the result (with `--dry-run`, of what it would become), one per top-level frame you touched, and writes them where `braincanvas shot` does (see "Seeing a board"). Use `--dry-run --shot` to check a large change before writing it.

| op | Fields (`?` = optional) | What it does |
|---|---|---|
| `frame` | `label?`, `in?`, position?, `color?`, `key?` | Creates an empty frame inside the frame `in` (without `in`: where the position's `<ref>` is, or the top level of the board) |
| `put` | `in?`, `items`, position? | Puts `items` into `in`, in the given order. A string moves an existing card or frame there (a frame moves with its contents). An object `{"text": ..., "color"?: ..., "key"?: ...}` creates a card |
| `delete` | `id`, `was?`, `contents?` | Deletes a card (`was` is required), a line or a frame. Deleting a frame keeps its contents where they are; `"contents": true` deletes them too. Lines attached to deleted nodes are deleted with them |
| `text` | `id`, `was`, `text` | Replaces the text of a card. The card's height follows the new text |
| `color` | `id`, `color` | Colors a card, frame or line. `null` removes the color |
| `rename` | `id`, `label` | Renames a frame. `""` removes the name |
| `line` | `from`, `to`, `label?`, `arrow?`, `color?`, `key?` | Adds a line. `arrow` is `"to"` (default), `"from"`, `"both"` or `"none"` |
| `layout` | `id`, `flow?`, `columns?`, `gap?`, `padding?`, `stretch?` | Sets a frame's layout values and lays it out again right away. `flow` is `"column"`, `"row"`, `"grid"` (needs `columns`), `"stacks"` (needs `columns`) or `"free"`. Fields you leave out keep their value (or match the frame's current look). Writing it with no change re-lays out a frame the user messed up |
| `resize` | `id`, `width?`, `height?` | Changes a card's width (its height follows its content) or the size of a frame without layout values. Refuses sizes that would cut off the contents |
| `align` | `items`, `to` | Aligns things directly inside the same free-form frame or the top level, like the app's align buttons. `to` is `"left"`, `"center-x"`, `"right"`, `"top"`, `"center-y"`, `"bottom"`, `"distribute-x"` or `"distribute-y"`. Refused if it would make things overlap |

- **Position** (one of these; the default is `"at": "end"`):
  - `"at": "start"` or `"at": "end"`: first or last. In a free-form frame and at the top level, that means above or below everything.
  - `"above"`, `"below"`, `"leftOf"` or `"rightOf": <ref>`: next to `<ref>`. Use these whenever the user says where something goes (上の方に, X の右に, Y の下に).
  - `"after"` or `"before": <ref>`: right after or before `<ref>` in a column, row, grid or stacks. Refused in a free-form frame and at the top level, where "after" could mean right or below.
  - `<ref>` must be directly inside `in`. If you leave out `in`, the frame (or top level) that holds `<ref>` is used.
- **Referring to things** (`id`, `in`, the position's `<ref>`, `from`, `to` and strings in `items`): an id from the outline, a `key` given earlier in the same batch, or the name of a frame when no other frame has that name. Refer to cards by id or key. A `key` is a temporary name that lives only inside the batch; the output tells you the id it got.
- **`was`**: the card's first line as the outline shows it. If it does not match, the card changed after you read it (the user may be editing it), and nothing is written. Read the outline again.

### Where things go

You never give coordinates. The command keeps each frame's arrangement (the outline shows it). The top level of the board is always free-form, even when its frames happen to sit in a row or a column.

- **Column and row.** In a column, things stack top to bottom in the order you give; in a row, left to right. Empty frames and new frames are columns. In a column, `above` and `below` mean `before` and `after`; in a row, `leftOf` and `rightOf` do. `leftOf` or `rightOf` in a column (`above` or `below` in a row) turns it into a row (a column) when `<ref>` is the only thing in it, and into a free-form frame otherwise. Tell the user when a frame changes like this. In a frame with layout values, it is refused unless `<ref>` is the only thing in it.
- **Grid.** Things go left to right, `columns` per row, and wrap to the next row. `leftOf` and `rightOf` mean `before` and `after`; `above` and `below` are refused (putting something in pushes everything after it along by one, so it would not end up above or below `<ref>`).
- **Stacks.** Each column is its own pile, so columns can hold different numbers of things (say 3 on the left and 1 on the right). `above` and `below` (or `before` and `after`) put it in `<ref>`'s column, right above or below `<ref>`. `leftOf` and `rightOf` put it in the next column at about `<ref>`'s height; if there is no column there, a new one is made (and `columns` goes up by one when needed). A second item goes below the first. With no position, it goes to the bottom of the rightmost column that has something in it.
- **Free-form and the top level.** What is there stays put, and a new or moved thing goes 40 away from its `<ref>`. If something sits between and leaves no room, the thing goes right after it, and `<ref>` and what lies beyond shift down or right. Inside a frame, nothing goes past the frame's margin. A frame placed above or left of something grows up or left as you fill it in the same batch, so the things below do not move.
- **Order.** Several items in one `put` keep the given order: top to bottom for `at`, `above` and `below`, left to right for `leftOf` and `rightOf`.
- **Growing and shrinking.** In a column or row, what comes after a change shifts by the amount it grew or shrank, and frames grow and shrink to fit. In a free-form frame and at the top level, things beyond shift down or right only as far as needed to keep 40 between them (a wider gap is used up first, and a gap already narrower than 40 is kept), and nothing moves back when something shrinks.
- **New cards.** A new card is as wide as the card it is put above or below (`before` and `after` too, in a column or stacks); otherwise, as wide as the cards in the column it goes into when they all have the same width; otherwise 260. Its height is measured from its content as the app draws it.

### Layout values

A frame can carry layout values (`"layout": {"flow": "column", "gap": 40, "padding": 40}` in the file): things are placed in order with the gap between them and the margin (padding) from the frame's edge, and the frame shrinks or grows to fit them exactly. Set or change them with the `layout` op.

| Value | Arrangement |
|---|---|
| `{"flow": "column"}` / `{"flow": "row"}` | One column, top to bottom / one row, left to right |
| `{"flow": "grid", "columns": 3}` | 3 per row; each column as wide as its widest item, each row as tall as its tallest |
| `{"flow": "stacks", "columns": 2}` | 2 columns, each piled from the top, rows not lined up. Which column a thing is in comes from its position (the outline shows it); empty columns sit at the right end, and when a column empties the ones to its right move left |
| `"stretch": true` (with any of the above) | The frames inside get the same height (in a row) or width (in a column) as the largest one; in a grid, the size of their cell; in stacks, as wide as the widest in their column. Cards keep their size |
| `{"flow": "free"}` | Free-form on purpose: nothing in it moves and it never gets values |

Choose by what the contents are:

| Contents | Layout |
|---|---|
| A list, or things read in order | column |
| Options or lanes side by side, to compare | row, with `stretch` for lanes (frames) |
| A table whose rows and columns line up | grid |
| Groups that hold different numbers of things | stacks |
| A flow of cards joined by lines, or an arrangement the user made by hand | no values (or `free`) |

- Frames you create get column, gap 40, margin 40.
- When a batch changes what is inside a column or row frame without values (puts something in or out, deletes something in it, changes the text or width of a card in it, or changes the size or layout values of a frame in it), that frame gets values matching its current look (gap and margin 20 or 40) and is laid out again, so its spacing becomes even. Frames whose contents you did not change keep their look. The output lists the frames that got values (並べ方の値を付けた枠); tell the user, and that ⌘Z in the app undoes it.
- The app keeps frames with layout values laid out too: when the user drags something into or out of one, resizes, adds or deletes something in it, the app lays it out again, so what the outline shows inside such a frame is what the user put there. When the user changes the width of such a frame itself, the app changes its number of columns (one column is a column; widening a column makes stacks with empty columns on the right; narrowing a row makes a grid). Picking 「自動で並べる」 from the right-click menu of a frame without layout values gives it column, row or stacks values that keep its current columns.
- When the user aligns things inside such a frame, or picks 「自動で並べるのをやめる」 from its right-click menu, the app switches it to `{"flow": "free"}` to keep their arrangement (the outline shows `自由な置き方（値）`); do not give it column, row, grid or stacks values again unless the user asks.

### Example and output

To put a new frame above everything on the board, and to move an existing card to the right of a frame:

```sh
braincanvas edit <board file> <<'EOF'
{"op": "frame", "label": "Summary", "at": "start", "key": "sum"}
{"op": "put", "in": "sum", "items": [{"text": "## Decided\nRetry three times"}]}
{"op": "put", "items": ["e5f60718293a4b5c"], "rightOf": "Design"}
EOF
```

The output says whether it wrote, how many things changed, the items it created (`<id>  <kind and name>  key: <key>`), the frames that got or changed layout values, the outline of each top-level frame you touched, and 点検: overlaps or nodes sticking out of a frame that this change created, and with `--shot` the pictures. Problems that existed before are only counted. If a new problem appears, look with `braincanvas shot` and tell the user.

Make one batch for one change the user asked for (for example, a frame with its cards and lines). After a large change, take a picture before you report.

## Seeing a board

The outline does not show colors at a glance, placement or how cramped things look. To see the board as the app draws it, take pictures:

```sh
braincanvas shot <board file> [--frame <frame name or id>] [--out <folder>]
```

- It draws the board with the app's own rendering (cards, frames, lines, colors, Mermaid) without opening a window, writes PNGs into a new folder under `shots/` next to the board file (`<folder>/.braincanvas/shots/`), and prints one line per image: its path, what it shows, its size and an estimate of its image tokens. Open the images with Read.
- Each time, it deletes the earlier pictures of the same board in that folder (except those taken in the last minute, which may belong to a shot running at the same time). Read the pictures right after you take them, and copy any you need to keep. `--out <folder>` writes somewhere else; you rarely need it.
- It reads the file, not the app: text the user is still typing is not shown, and nodes the app has not placed yet are left out and counted in the output.
- A board that fits in one image (at 0.5×) comes as one picture. A larger board comes as an overview (scaled down: layout, colors and lines; small text may be unreadable), one image per outermost frame (0.5×, readable) and one for the cards outside frames. Frames are not cut: a frame too large for one image is split into its inner frames, and one without inner frames into a grid.
- Read the single image or the overview first, then only the frame images you need. `--frame` takes one frame.
- Take pictures:
  - when the user says they arranged, grouped or colored things, or asks whether you can see the board;
  - after you add many cards or move things, before you report, to check that the result is tidy and nothing overlaps;
  - when the user says the board looks messy or wrong.
- If something is not where the user wants it, move it with `put` and a position (for example `"above": <ref>`), then take a picture again. Do not ask the user to drag it.
- Pictures show neither ids nor exact text. Use the outline for anything you will change.

## Creating a board

- Write `<folder>/.braincanvas/<name>.canvas` containing `{ "nodes": [], "edges": [] }` with 2-space indentation, creating `.braincanvas/` if it is missing, then add the content with `braincanvas edit`. If it is not obvious which folder the board belongs in, ask.
- Build it from frames: one frame per topic, each with the layout that fits its contents (see "Layout values"), placed with positions (`below`, `rightOf`) at the top level. Make each frame and its contents in one batch, and check a large batch with `--dry-run --shot` before writing it.
- The app does not watch for new boards. Tell the user to press ↻ (読み直す) at the top of the board list to see it.

For example, a goal, and below it two options side by side as lanes of the same height:

```sh
braincanvas edit <board file> <<'EOF'
{"op": "frame", "label": "Goal", "key": "goal"}
{"op": "put", "in": "goal", "items": [{"text": "## Goal\nShip the importer by June"}]}
{"op": "frame", "label": "Options", "below": "goal", "key": "opts"}
{"op": "layout", "id": "opts", "flow": "row", "stretch": true}
{"op": "frame", "label": "Rewrite", "in": "opts", "key": "a"}
{"op": "frame", "label": "Patch", "in": "opts", "key": "b"}
{"op": "put", "in": "a", "items": [{"text": "## Pros\nClean design"}, {"text": "## Cons\n- Takes three weeks\n- Touches every module"}]}
{"op": "put", "in": "b", "items": [{"text": "## Pros\nOne week"}]}
EOF
```

## Finding what the user points at

The user names things by frame name or card heading. Look for them in the outline: frame names, and the first lines of cards. `--frame <name>` narrows the outline to one frame, and `--text` shows whole cards. To see how they are laid out, take `braincanvas shot <board file> --frame <frame name>`.

## Undo and safety

When the board has been open in the app, the user can undo each of your writes with ⌘Z: one write (one `braincanvas edit` run) is one step. A board not opened in the app since it started cannot be undone, and there is no version history yet. Before deleting or rewriting existing cards, frames or lines, confirm with the user.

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
