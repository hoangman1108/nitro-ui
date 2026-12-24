#!/usr/bin/env bash
set -euo pipefail

hermesc=$1
output=$2

# These shapes have different prototypes but share one key buffer.
cat > "$output/base.js" <<'JS'
globalThis.custom = {__proto__: null, x: 1, y: 2};
globalThis.plain = {x: 3, y: 4};
JS
"$hermesc" -O -emit-binary -out "$output/base.hbc" "$output/base.js"
"$hermesc" -O -emit-binary -base-bytecode "$output/base.hbc" -out "$output/same.hbc" "$output/base.js"

# With new keys the old compiler can succeed but reuse x and y for the new object.
cp "$output/base.js" "$output/update.js"
echo 'globalThis.added = {other: 456, more: 789};' >> "$output/update.js"
"$hermesc" -O -emit-binary -base-bytecode "$output/base.hbc" -out "$output/update.hbc" "$output/update.js"
"$hermesc" -dump-bytecode "$output/update.hbc" > "$output/update.txt"
keys=$(grep -c '^\[String ' "$output/update.txt")
test "$keys" = 4
