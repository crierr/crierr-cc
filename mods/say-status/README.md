# say-status

Speaks Claude's status aloud with the macOS `say` command, so you can look away while it works.

## Requirements

macOS (the `say` command). Each turn-end summary is a Haiku call, billed like any other request. It runs off the turn's path, and `say` runs detached, so nothing waits on Haiku or on the audio.

One sentence plays at a time across all your sessions: `say` runs under a lock (`lockf`, part of macOS, on `~/Library/Caches/say-status.lock`), so later sentences wait for it and then play.

## Install

```
/plugin marketplace add crierr/crierr-cc
/plugin install say-status@crierr-cc
/reload-plugins
```

## Usage

- **A turn ends:** Haiku writes one short spoken sentence about Claude's last message ("fixed the login redirect, tests pass"), in the language of that message, and tells its locale in the same answer (`ko_KR: ...`, `en_US: ...`). It is asked for plain words only, and the sentence is then filtered to letters, digits, spaces and `. , ? !` before `say` gets it, since `say` reads symbols badly. Interrupted turns, subagents and empty answers are not spoken.
- **The voice follows the language.** macOS's default voice reads languages like Korean badly, so each summary is said with a voice for its locale, taken from `say -v ?` (read once per session): a `(Premium)` voice first, then `(Enhanced)`, then a normal one, skipping novelty voices (Albert, Fred, Zarvox and the like). A voice of the full locale (`ko_KR`) wins, else one of the same language (`ko`), else the system voice. The exception is the `defaultLanguage` (English unless you change it): it is said with your system voice, with no `-v`, because that voice (often a Siri voice, which `say -v ?` does not list) reads it better than any listed one; only the `voice` setting replaces it. A reply with no valid locale is said with the `voice` setting, or the system voice.
- **Claude waits for you** (a permission prompt, an idle prompt or a question): it says "<project> needs you", where the project is the folder the session runs in, always in English, with the `voice` setting or the system voice. No Haiku call.
- While speaking is on, 🗣️ shows above the prompt, at the start of the first row of the band: at the start of cache-timer's `cache expired` line when that shows, else on a row of its own. The rows beside it stay aligned. Pressing 🗣️ turns speaking off for the session. It is hidden while a survey is shown, and an off session gets no extra row.
- Every session starts silent. `/say` toggles speaking for that session only, so many sessions (coord workers) stay quiet unless you ask. `/say on` and `/say off` set it whatever it was, so a coordinator can send a worker `/say on` blindly.

| Command | Does |
| --- | --- |
| `/say` | Toggle speaking in this session, and say the new state |
| `/say on` | Speak, in this session |
| `/say off` | Stay silent (the default) |

The choice is kept in the session only: other sessions, running or new, are not affected. `/clear` keeps it, and it is gone when the session ends; a new session always starts silent. The choice is never written to disk.

## Settings

Change with `/config`.

| Setting | Default | What |
| --- | --- | --- |
| `voice` | empty | Passed to `say -v`, e.g. `Samantha`. It is used for its own locale only (Samantha: `en_US`) and for the "needs you" phrase: other languages still pick their own voice. Empty: the system voice. List them with `say -v ?`. |
| `defaultLanguage` | `en` | Two letters: the language your system voice speaks. A summary in it is said with the system voice (no `-v`) and never gets an automatic voice, unless `voice` is set for its locale. Other languages pick a voice by themselves. |

[← all mods](../../README.md)
