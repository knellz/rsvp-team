#!/bin/sh
# Publish the team page to GitHub Pages (branch gh-pages holds only the site files).
# Run from the repo root: sh publish-pages.sh
set -e
ROOT="$(pwd)"
TMP="$(mktemp -d)"
cp index.html app.js make.js style.css manifest.webmanifest robots.txt logo.png logo-mark.png icon-512.png apple-touch-icon.png "$TMP"/
cp -r fonts "$TMP"/
touch "$TMP/.nojekyll"
cd "$TMP"
git init -q -b gh-pages
git add -A
git commit -q -m "Publish team page $(date +%Y-%m-%d\ %H:%M)"
git push -q -f "$(git -C "$ROOT" remote get-url origin)" gh-pages
cd "$ROOT"; rm -rf "$TMP"
echo "published"
