#!/bin/sh
# Uso: chrome.sh <arquivo.html> <saida> [screenshot|pdf] [LARGURAxALTURA]
# Renderiza um HTML local com o Chrome headless (screenshot PNG ou PDF).
set -e
IN="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
OUT="$2"
MODE="${3:-screenshot}"
SIZE="${4:-1400,900}"
URL="file://$(printf '%s' "$IN" | sed 's/ /%20/g')"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROFILE="${TMPDIR:-/tmp}/plantabem-chrome"
if [ "$MODE" = "pdf" ]; then
  FLAG="--print-to-pdf=$OUT"
  EXTRA="--no-pdf-header-footer"
else
  FLAG="--screenshot=$OUT"
  EXTRA="--window-size=$SIZE --default-background-color=00000000"
fi
perl -e 'alarm 90; exec @ARGV' "$CHROME" --headless=new --disable-gpu --no-first-run \
  --user-data-dir="$PROFILE" --hide-scrollbars --virtual-time-budget=4000 \
  $EXTRA "$FLAG" "$URL" </dev/null 2>/dev/null
