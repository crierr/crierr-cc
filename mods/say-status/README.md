# say-status

Speaks Claude's status aloud with the macOS `say` command, so you can look away while it works.

## Requirements

macOS (the `say` command). Each turn-end summary is a Haiku call, billed like any other request. It runs off the turn's path, and `say` runs detached, so nothing waits on Haiku or on the audio.

## Install

```
/plugin marketplace add crierr/crierr-cc
/plugin install say-status@crierr-cc
/reload-plugins
```

## Usage

- **A turn ends:** Haiku writes one short spoken sentence about Claude's last message ("fixed the login redirect, tests pass"). It is asked for plain words only, and the text is then filtered to letters, digits, spaces and `. , ? !` before `say` gets it, since `say` reads symbols badly. Interrupted turns, subagents and empty answers are not spoken.
- **Claude waits for you** (a permission prompt, an idle prompt or a question): it says "<project> needs you", where the project is the folder the session runs in. No Haiku call.
- While speaking is on, 🗣️ shows above the prompt, at the start of the first row of the band: with cache-timer, at the start of its line, and alone, on a row of its own. The rows beside it stay aligned. Pressing 🗣️ turns speaking off for the session. It is hidden while a survey is shown, and an off session gets no extra row.
- Every session starts silent. `/say-status on` turns speaking on for that session only, so many sessions (coord workers) stay quiet unless you ask: a coordinator can send a worker `/say-status on`.

| Command | Does |
| --- | --- |
| `/say-status` | Show whether speaking is on or off, in this session |
| `/say-status on` | Speak, in this session |
| `/say-status off` | Stay silent (the default) |

The choice is kept in the session only: other sessions, running or new, are not affected, and it is gone when the session ends.

## Settings

Change with `/config`.

| Setting | Default | What |
| --- | --- | --- |
| `voice` | empty | Passed to `say -v`, e.g. `Samantha`. Empty is the system voice. List them with `say -v ?`. |

[← all mods](../../README.md)
