#!/usr/bin/env bash
# Plays one scripted case on the live chain, end to end, and saves every
# transaction and the state read back from the chain to docs/runs/.
#
#   scripts/live-case.sh            # uses deployments/onyx-1.json
#
# The deploy key plays every part here (operator, ARIA's moves, and the
# detective), so this proves the realms work on chain; real players use
# their own wallets in the game.
set -euo pipefail

KEY="${KEY:-awh-operator}"
CHAINID="${CHAINID:-onyx-1}"
PASSFILE="${PASSFILE:-$HOME/.awh/keypass}"
root="$(cd "$(dirname "$0")/.." && pwd)"
dep="$root/deployments/$CHAINID.json"
REMOTE="$(sed -n 's/.*"remote": "\(.*\)".*/\1/p' "$dep")"
path() { sed -n "s/.*\"$1\": {\"pkgpath\": \"\([^\"]*\)\".*/\1/p" "$dep"; }
CASEFILE="$(path casefile)"; ARIA="$(path aria)"; FACILITIES="$(path facilities)"; RECORDS="$(path records)"

stamp="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
log="$(mktemp)"
txs="$(mktemp)"   # calls run in $(...) subshells, so collect transactions in a file

call() { # call <pkgpath> <func> [args...]  -> prints the return value line
  local pkg="$1" fn="$2"; shift 2
  local args=()
  for a in "$@"; do args+=(-args "$a"); done
  local out
  out="$(gnokey maketx call -pkgpath "$pkg" -func "$fn" "${args[@]}" \
    -gas-fee 100000ugnot -gas-wanted 30000000 -broadcast -chainid "$CHAINID" -remote "$REMOTE" \
    -insecure-password-stdin "$KEY" < "$PASSFILE" 2>&1)" || { echo "$out" >&2; exit 1; }
  local hash height
  hash="$(echo "$out" | awk '/TX HASH/ {print $NF}')"
  height="$(echo "$out" | awk '/HEIGHT/ {print $NF}')"
  echo "{\"func\": \"${pkg##*/}.$fn\", \"tx\": \"$hash\", \"height\": $height}" >> "$txs"
  echo "  ${pkg##*/}.$fn  height $height  tx $hash" >&2
  echo "$out" | grep -m1 "^(" || true   # the return value line, e.g. ("c1" string)
}
query() { gnokey query vm/qeval -remote "$REMOTE" -data "$1" 2>&1 | sed -n 's/^data: //p'; }
unquote() { sed -E 's/^\("(.*)" string\)$/\1/; s/\\"/"/g'; }

echo "live-case: playing one case on $CHAINID" >&2
id="$(call "$CASEFILE" Open 1 | sed -E 's/^\("(.*)" string\)$/\1/')"
echo "  case id: $id" >&2

call "$FACILITIES" Sync "$id" "door7@22:14" "R. Okafor" "nightly sync" >/dev/null
key="$(call "$ARIA" Launder "$id" "door7@22:14" "M. Vance" "nightly sync correction" | sed -E 's/^\(([0-9]+) int\)$/\1/')"
echo "  ARIA's laundered edit is trail entry #$key" >&2

salt="$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
seal="$(printf '%s' "r. okafor|$key|$salt" | sha256sum | cut -d' ' -f1)"
# Keep the salt before sealing: if the RPC drops mid-run, the case can still be revealed.
mkdir -p "$HOME/.awh/cases" && printf 'culprit=R. Okafor\nkey=%s\nsalt=%s\n' "$key" "$salt" > "$HOME/.awh/cases/$CHAINID-$id"
call "$CASEFILE" Seed "$id" "The Tuesday Leak" "$seal" >/dev/null
call "$CASEFILE" Accuse "$id" "R. Okafor" "$key" >/dev/null
status="$(call "$CASEFILE" Reveal "$id" "R. Okafor" "$key" "$salt" | unquote)"
echo "  verdict: $status" >&2

case_json="$(query "$CASEFILE.CaseJSON(\"$id\")" | unquote)"
trail_json="$(query "$RECORDS.TrailJSON(\"$id\")" | unquote)"

mkdir -p "$root/docs/runs"
out="$root/docs/runs/$stamp-live-case.json"
{
  echo "{"
  echo "  \"chainid\": \"$CHAINID\","
  echo "  \"remote\": \"$REMOTE\","
  echo "  \"case\": \"$id\","
  echo "  \"verdict\": \"$status\","
  echo "  \"salt\": \"$salt\","
  echo "  \"seal\": \"$seal\","
  echo "  \"transactions\": ["
  sed 's/^/    /; $!s/$/,/' "$txs"
  echo "  ],"
  echo "  \"readBack\": {"
  echo "    \"case\": $case_json,"
  echo "    \"trail\": $trail_json"
  echo "  }"
  echo "}"
} > "$out"
echo "live-case: wrote ${out#$root/}" >&2
