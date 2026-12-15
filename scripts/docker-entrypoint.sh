#!/bin/sh
set -eu

bun ./scripts/run-drizzle-migrations.mjs
exec bun ./build/index.js
