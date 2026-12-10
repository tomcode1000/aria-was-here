#!/usr/bin/env bash
# Plays one archive case on the live chain with nothing but a wallet: no game
# server, no seal, no operator. The case is staged inside your OpenArchive
# transaction and judged by casefile's own rule when you accuse.
#
#   KEY=<your gnokey key> scripts/archive-case.sh [level]
#
# It accuses the right person with ARIA's frame-up, reads the verdict back from
# the chain, and saves every transaction and read-back to docs/runs/.
set -euo pipefail

KEY="${KEY:-awh-operator}"
CHAINID="${CHAINID:-onyx-1}"
PASSFILE="${PASSFILE:-$HOME/.awh/keypass}"
LEVEL="${1:-1}"
root="$(cd "$(dirname "$0")/.." && pwd)"
dep="$root/deployments/$CHAINID.json"
REMOTE="$(sed -n 's/.*"remote": "\(.*\)".*/\1/p' "$dep")"
path() { sed -n "s/.*\"$1\": {\"pkgpath\": \"\([^\"]*\)\".*/\1/p" "$dep"; }
CASEFILE="$(path casefile)"; ARCHIVE="$(path archive)"; ARIA="$(path aria)"; RECORDS="$(path records)"
txs="$(mktemp)"

call() { # call <pkgpath> <func> [args...] -> prints the return value line
  local pkg="$1" fn="$2"; shift 2
  local args=() out hash height gas
  for a in "$@"; do args+=(-args "$a"); done
  out="$(gnokey maketx call -pkgpath "$pkg" -func "$fn" "${args[@]}" \
    -gas-fee 1000000ugnot -gas-wanted 200000000 -broadcast -chainid "$CHAINID" -remote "$REMOTE" \
    -insecure-password-stdin "$KEY" < "$PASSFILE" 2>&1)" || { echo "$out" >&2; exit 1; }
  hash="$(echo "$out" | awk '/TX HASH/ {print $NF}')"
  height="$(echo "$out" | awk '/HEIGHT/ {print $NF}')"
  gas="$(echo "$out" | awk '/GAS USED/ {print $NF}')"
  echo "{\"func\": \"${pkg##*/}.$fn\", \"args\": \"$*\", \"tx\": \"$hash\", \"height\": $height, \"gasUsed\": $gas}" >> "$txs"
  echo "  ${pkg##*/}.$fn  height $height  gas $gas  tx $hash" >&2
  echo "$out" | grep -m1 "^(" || true
}
query() { gnokey query vm/qeval -remote "$REMOTE" -data "$1" 2>&1 | sed -n 's/^data: //p'; }
unq() { sed -E 's/^\("(.*)" string\)$/\1/; s/^\(([0-9]+) int\)$/\1/' | sed 's/\\"/"/g'; }

player="$(gnokey list | awk -v k="$KEY" '$2==k {for(i=1;i<=NF;i++) if($i=="addr:") {print $(i+1); exit}}' | tr -d ',')"
echo "archive case: $player opens a level $LEVEL case on $CHAINID" >&2
id="$(call "$CASEFILE" OpenArchive "$LEVEL" | unq)"
key="$(query "$ARCHIVE.KeySeq(\"$id\")" | unq)"
culprit="$(query "$ARCHIVE.Culprit()" | unq)"
exposedBefore="$(query "$ARIA.Exposed()" | unq)"
echo "  case $id: ARIA's frame-up is entry #$key; accusing $culprit" >&2
call "$CASEFILE" Accuse "$id" "$culprit" "$key" > /dev/null
verdict="$(query "$CASEFILE.CaseJSON(\"$id\")" | unq)"
trail="$(query "$RECORDS.TrailJSON(\"$id\")" | unq)"
exposedAfter="$(query "$ARIA.Exposed()" | unq)"

stamp="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
out="$root/docs/runs/$stamp-archive-case-$id.json"
{
  echo "{"
  echo "  \"what\": \"An archive case played with only a wallet: OpenArchive staged the night records and ARIA's frame-up in the player's own transaction; Accuse was judged by casefile's rule. No game server, seal or operator took part.\","
  echo "  \"chainid\": \"$CHAINID\", \"player\": \"$player\", \"case\": \"$id\", \"level\": $LEVEL,"
  echo "  \"transactions\": ["
  sed '$!s/$/,/' "$txs" | sed 's/^/    /'
  echo "  ],"
  echo "  \"keySeq\": $key,"
  echo "  \"trailReadBack\": $trail,"
  echo "  \"caseReadBack\": $verdict,"
  echo "  \"ariaExposed\": {\"before\": $exposedBefore, \"after\": $exposedAfter},"
  echo "  \"gnoweb\": \"https://onyx.testnets.gno.land/${CASEFILE#gno.land/}:case/$id\""
  echo "}"
} > "$out"
echo "archive case: saved ${out#$root/}" >&2
