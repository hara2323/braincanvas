---
name: braincanvas
description: Read and write BrainCanvas boards (JSON Canvas files in `.braincanvas/` folders). Use when the user mentions a board (盤面, ボード, キャンバス), BrainCanvas or a `.canvas` file, asks to put ideas, a discussion or a design onto a board, or asks to write a document from a board.
---

# BrainCanvas boards

BrainCanvas is a desktop canvas app that the user keeps open beside Claude Code. A board is a JSON Canvas 1.0 file. You read and edit the file directly. If the board is open in the app, your change shows up at once, and what you added or changed glows amber for a few seconds.

## Where boards are

- A board is `<folder>/.braincanvas/<board name>.canvas`. A repository can have many `.braincanvas/` folders, in any folder, each holding several boards.
- Find them with Glob `**/.braincanvas/*.canvas`. The app lists only files directly inside `.braincanvas/`, and skips `.git`, `node_modules` and `.claude`.
- `braincanvas [folder]` opens the app on a folder (default: the current folder). The user runs it; you do not need to.

## Format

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
| Color | `"color"` on cards, frames and lines: `"1"` red, `"2"` orange, `"3"` yellow, `"4"` green, `"5"` cyan, `"6"` purple, or `"#rrggbb"` |
| id | 16 lowercase hex characters, unique within the board |

Card text is Markdown: CommonMark plus GitHub's tables, task lists and strikethrough. A ` ```mermaid ` code block is drawn as a diagram. Raw HTML is shown as plain text, only `http`/`https` links are clickable, and images are not shown yet. The app keeps other node types (`file`, `link`) in the file but does not show them.

## Seeing a board

The JSON does not show what the user sees. Frame contents are decided by position, and the user often groups cards by color, by placement or by lines. To see the board as the app draws it, take pictures:

```sh
braincanvas shot <board file> [--frame <frame name or id>] [--out <folder>]
```

- It draws the board with the app's own rendering (cards, frames, lines, colors, Mermaid) without opening a window, writes PNGs into a new folder under `--out` (default: the OS temp folder), and prints one line per image: its path, what it shows, its size and an estimate of its image tokens. Pass your scratchpad as `--out`, then open the images with Read.
- It reads the file, not the app: text the user is still typing is not shown, and nodes the app has not placed yet (no `x`/`y`) are left out and counted in the output.
- A board that fits in one image (at 0.5×) comes as one picture. A larger board comes as an overview (scaled down: layout, colors and lines; small text may be unreadable), one image per outermost frame (0.5×, readable) and one for the cards outside frames. Frames are not cut: a frame too large for one image is split into its inner frames, and one without inner frames into a grid.
- Read the single image or the overview first, then only the frame images you need. `--frame` takes one frame.
- Take pictures:
  - when the user says they arranged, grouped or colored things, or asks whether you can see the board;
  - after you add many cards or move things, before you report, to check that the result is tidy and nothing overlaps;
  - when the user says the board looks messy or wrong.
- Pictures show neither ids nor exact text. Read the JSON for anything you will edit.
- If the command is not available, read the JSON as before.

## Rules for writing

1. Re-read the file right before you write, and change only what you mean to change (Edit, not a full rewrite). The user may be editing the same board in the app.
2. Leave out `x`, `y`, `width` and `height` for new cards and frames. The app places a new card next to the card it is linked to (otherwise in free space), sizes it from its content, and writes the values back. Do not move existing cards unless asked.
3. Write a new card and the lines that connect it in the same write. If the card arrives first, the app places it as an unconnected card.
4. To put a card in a frame, give the card `"frame": "<frame id>"`. The app places it in free space inside the frame (growing the frame downward when full) and removes the field. Only cards can go in frames; frames inside frames are not supported.
5. A new frame without a size is sized to fit the cards that name it in `"frame"`. Write the frame and its cards in the same write.
6. Append new cards to the end of `nodes`, and put new frames right after the last existing frame. The order of `nodes` is the stacking order, and frames always stay below cards.
7. Do not write `fromSide` or `toSide`; the app picks the sides of a line. Both ends of a line must be ids of existing nodes, so when you delete a node, delete its lines too.

## Creating a board

- Write `<folder>/.braincanvas/<name>.canvas`, creating `.braincanvas/` if it is missing. Start from `{ "nodes": [], "edges": [] }` with 2-space indentation, plus your content. If it is not obvious which folder the board belongs in, ask.
- The app does not watch for new boards. Tell the user to press ↻ (読み直す) at the top of the board list to see it.

## Finding what the user points at

The user names elements by frame name or card heading. Search `label` for frames and `text` for cards. To list a frame's contents, compare positions: the nodes whose boxes lie inside the frame's box. To see how they are laid out, take `braincanvas shot <board file> --frame <frame name>`.

## Undo and safety

The app's ⌘Z undoes only the user's own edits, not yours, and there is no version history yet. Before deleting or rewriting existing cards, frames or lines, confirm with the user.

## Writing a document from a board

Read the file. Cards are Markdown. Use frames (by position) for grouping, and lines (`fromNode` → `toNode`, with labels) for relations. Take pictures too, so that grouping by color or placement is not missed.
