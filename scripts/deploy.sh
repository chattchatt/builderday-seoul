#!/bin/sh
# Build a static export and publish out/ to the gh-pages branch (GitHub Pages).
# The deploy repo's git data lives in a fresh temp dir, never inside the project.
set -e
cd "$(dirname "$0")/.."
pnpm build
touch out/.nojekyll
GD="$(mktemp -d)/pages.git"
git --git-dir="$GD" --work-tree=out init -q -b gh-pages
git --git-dir="$GD" --work-tree=out add -A
git --git-dir="$GD" --work-tree=out commit -qm "deploy $(date +%H:%M:%S)"
git --git-dir="$GD" --work-tree=out push -qf https://github.com/chattchatt/builderday-seoul.git gh-pages
echo "deployed: https://chattchatt.github.io/builderday-seoul/"
