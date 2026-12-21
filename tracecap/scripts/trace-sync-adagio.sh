#!/bin/sh
# Shim for existing largo LaunchAgents; switch them to trace-sync-adagio.py, then delete this file.
PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH" exec uv run --script "$(dirname "$0")/trace-sync-adagio.py" "$@"
