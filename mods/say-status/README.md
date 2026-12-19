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
- Coord workers (sessions with `COORD_WORKER` set) are always silent.

| Command | Does |
| --- | --- |
| `/say-status on` | Speak (the default) |
| `/say-status off` | Stay silent |

The setting survives restarts.

## Settings

Change with `/config`.

| Setting | Default | What |
| --- | --- | --- |
| `voice` | empty | Passed to `say -v`, e.g. `Samantha`. Empty is the system voice. List them with `say -v ?`. |

[← all mods](../../README.md)
