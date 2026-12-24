#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
source_dir=../../Sources/NitroBundleStorage
binary=$(mktemp)
trap 'rm -f "$binary"' EXIT
"${CXX:-clang++}" -std=c++20 -Wall -Wextra -Werror -pthread -I"$source_dir/include" \
  "$source_dir/BundleStorage.cpp" BundleStorageTests.cpp -o "$binary"
"$binary"

"${CXX:-clang++}" -std=c++20 -Wall -Wextra -Werror -pthread -I"$source_dir/include" \
  "$source_dir/BundleStorage.cpp" "$source_dir/DirectoryStore.cpp" DirectoryStoreTests.cpp -o "$binary"
"$binary"

if [[ $(uname) == Darwin ]]; then
  output=$(mktemp -d)
  trap 'rm -f "$binary"; rm -rf "$output"' EXIT
  echo "module NitroBundleStorage { umbrella \"$PWD/$source_dir/include/NitroBundleStorage\" export * }" > "$output/module.modulemap"
  for source in BundleStorage DirectoryStore; do
    clang++ -std=c++20 -I"$source_dir/include" -c "$source_dir/$source.cpp" -o "$output/$source.o"
  done
  swiftc -swift-version 6 -I "$output" ../../Sources/NitroUIRuntime/BundleStore.swift DebugStore.swift \
    "$output"/*.o -lc++ -o "$output/store"
  "$output/store"
fi
