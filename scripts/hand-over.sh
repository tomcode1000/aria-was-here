#!/usr/bin/env bash
# Hands the operator role of casefile, facilities and aria to a new address, on chain.
# Run by the current operator key. Every hand-over is a public transaction.
#   scripts/hand-over.sh g1newaddress...
set -euo pipefail
NEXT="${1:?usage: scripts/hand-over.sh <g1 address>}"
[[ "$NEXT" =~ ^g1[0-9a-z]{38}$ ]] || { echo "not a g1 address" >&2; exit 1; }
KEY="${KEY:-awh-operator}"
CHAINID="${CHAINID:-onyx-1}"
PASSFILE="${PASSFILE:-$HOME/.awh/keypass}"
root="$(cd "$(dirname "$0")/.." && pwd)"
dep="$root/deployments/$CHAINID.json"
REMOTE="$(sed -n 's/.*"remote": "\(.*\)".*/\1/p' "$dep")"
for realm in casefile facilities aria; do
  pkg="$(sed -n "s/.*\"$realm\": {\"pkgpath\": \"\([^\"]*\)\".*/\1/p" "$dep")"
  out="$(gnokey maketx call -pkgpath "$pkg" -func SetOperator -args "$NEXT" \
    -gas-fee 100000ugnot -gas-wanted 30000000 -broadcast -chainid "$CHAINID" -remote "$REMOTE" \
    -insecure-password-stdin "$KEY" < "$PASSFILE" 2>&1)" || { echo "$out" >&2; exit 1; }
  echo "$realm.SetOperator -> $NEXT  height $(echo "$out" | awk '/HEIGHT/ {print $NF}')  tx $(echo "$out" | awk '/TX HASH/ {print $NF}')"
done
