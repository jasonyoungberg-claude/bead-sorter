#!/usr/bin/env bash
# Publish into the gh-pages branch that GitHub Pages serves. Used by the Pages and Android APK workflows.
#
#   deploy-pages.sh <src-dir> <dest>   copy src-dir to <dest> ("." = site root, which keeps pr/ and apk/;
#                                      any other <dest> keeps its own apk/, e.g. pr/12/apk from the APK workflow)
#   deploy-pages.sh --remove <dest>    delete <dest>, e.g. pr/12 when a PR closes
#
# gh-pages is kept as a single commit (force-pushed with a lease) so APKs and previews don't pile up in history.
# Concurrent deploys from different workflows retry on a lost race. Needs GITHUB_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail

if [ "$1" = "--remove" ]; then SRC=""; else SRC=$(realpath "$1"); fi
DEST=$2
HERE=$(dirname "$(realpath "$0")")
REMOTE=${PAGES_REMOTE:-"https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

for attempt in 1 2 3 4 5; do
  rm -rf "$WORK/site"
  if git ls-remote --exit-code --heads "$REMOTE" gh-pages >/dev/null 2>&1; then
    git clone -q --depth 1 --branch gh-pages "$REMOTE" "$WORK/site"
    LEASE=$(git -C "$WORK/site" rev-parse HEAD)
  else
    git init -q "$WORK/site"
    LEASE=""
  fi
  cd "$WORK/site"

  if [ -z "$SRC" ]; then
    rm -rf "./$DEST"
  elif [ "$DEST" = "." ]; then
    find . -mindepth 1 -maxdepth 1 ! -name .git ! -name pr ! -name apk -exec rm -rf {} +
    cp -a "$SRC"/. ./
  else
    mkdir -p "$DEST"
    find "./$DEST" -mindepth 1 -maxdepth 1 ! -name apk -exec rm -rf {} +
    cp -a "$SRC"/. "$DEST"/
  fi
  touch .nojekyll
  node "$HERE/pages-index.mjs" .

  git checkout -q --orphan publish
  git add -A
  git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit -q -m "Publish ${DEST} from ${GITHUB_SHA:-local}"
  if git push -q --force-with-lease="gh-pages:${LEASE}" "$REMOTE" publish:gh-pages; then
    echo "Published ${DEST}"
    exit 0
  fi
  echo "gh-pages changed while deploying; retrying (${attempt})"
  cd /
  sleep $((attempt * 5))
done
echo "Could not publish to gh-pages" >&2
exit 1
