# english-coach

Checks the English of each prompt you type with Haiku and shows corrections as cards, so you can learn from your own mistakes while you work.

## Requirements

Nothing beyond Claude Code. Each check is a Haiku call, billed like any other request. It runs off the prompt's path, so your prompt never waits for it.

## Install

```
/plugin marketplace add crierr/crierr-cc
/plugin install english-coach@crierr-cc
/reload-plugins
```

## Usage

Type prompts as usual. When one has a mistake, a card appears in the side pane and in the chat, under your prompt:

- a tag: grammar, word choice or naturalness
- the sentence with the changed words struck out (−) and the fix (+)
- a one-line reason, and ≈ a natural rewrite when the plain fix still reads clunky

![english-coach: a chat card with the type tag, the struck-out and fixed lines, the reason and a natural rewrite](../../docs/screenshots/english-coach.png)

Code, fenced blocks, quoted lines, commands and paths are not checked. Slash commands and prompts that did not come from you are skipped, and so are coord workers (sessions with `COORD_WORKER` set).

| Command | Does |
| --- | --- |
| `/english-coach` | Show or hide the side pane |
| `/english-coach on` | Turn the coach on |
| `/english-coach off` | Turn the coach off |

In the pane, ✕ dismisses a card and **show in chat** turns the in-chat cards on or off. The pane keeps the last 50 cards.

Chat cards are display only: the model never sees them.

## Files

| File | What |
| --- | --- |
| `~/.config/english-coach/instructions.md` | Your own rules, one per line, e.g. `Omitting "I" at the start of a sentence is fine.` They override the coach's defaults. Read on every check. |
| `~/.local/state/english-coach/log.md` | Every correction, appended with a timestamp, to review later. |

[← all mods](../../README.md)
