#!/bin/sh
# Arma la versión online y la sube a la rama gh-pages, si cambió algo.
set -e
cd "$(dirname "$0")/.."
python3 online/build.py dist
T=$(mktemp -d); trap 'git worktree remove --force "$T" 2>/dev/null || true' EXIT
git fetch -q origin gh-pages 2>/dev/null && git worktree add -q --detach "$T" FETCH_HEAD || { git worktree add -q --detach "$T"; git -C "$T" checkout -q --orphan paginas; }
git -C "$T" rm -rqf . 2>/dev/null || true
cp -r dist/. "$T/"
git -C "$T" add -A
if git -C "$T" diff --cached --quiet; then echo 'sin cambios'; exit 0; fi
git -C "$T" commit -q -m "${1:-Actualizar la página}"
git -C "$T" push origin HEAD:refs/heads/gh-pages
