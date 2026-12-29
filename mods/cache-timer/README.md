# cache-timer

One line above the prompt tells you the prompt cache has expired. Optional keepwarm pings hold it while you are idle.

## Requirements

Nothing beyond Claude Code. Keepwarm pings are model calls, billed like any other request.

## Install

```
/plugin marketplace add crierr/crierr-cc
/plugin install cache-timer@crierr-cc
/reload-plugins
```

Change settings with `/config`.

## Usage

Once the prompt cache has expired, a line shows above the prompt:

```
cache expired
```

It goes away when the next model request restarts the cache. While the cache is warm, and before the first request, the mod shows nothing.

| Setting | Values | Default |
| --- | --- | --- |
| Mode | `default`: show only. `keepwarm`: ping the model 1 minute before expiry | `default` |
| Cache TTL (seconds) | `300` for a 5-minute cache, `3600` for 1 hour | `300` |
| Max keepwarm pings while idle | number; each ping re-reads the whole context | `6` |

Keepwarm pings are model calls, billed like any other request. A failed ping shows one toast and is not retried: the cache expires unless a new request restarts it.

[← all mods](../../README.md)
