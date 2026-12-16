#!/usr/bin/env bash
# Deploys the five realms to a Gno.land chain under the operator's address namespace
# (gno.land/r/<address>/envydia/...).
#
#   scripts/deploy.sh                # Onyx testnet (onyx-1)
#   KEY=awh-operator REMOTE=... CHAINID=... scripts/deploy.sh
#   mainnet: CHAINID=gnoland-1 REMOTE=https://rpc.gno.land:443 NS_SUFFIX=hq \
#            GAS_WANTED=90000000 GAS_FEE=200000ugnot MAX_DEPOSIT=60000000ugnot scripts/deploy.sh
#
# The source uses gno.land/r/ariawashere/... and a fixed test operator address.
# This script copies each realm (without tests) to a build folder, rewrites both
# to the deploy key's namespace and address, uploads them in dependency order,
# and records what it deployed in deployments/<chainid>.json.
set -euo pipefail

KEY="${KEY:-awh-operator}"
REMOTE="${REMOTE:-https://rpc.onyx.testnets.gno.land:443}"
CHAINID="${CHAINID:-onyx-1}"
PASSFILE="${PASSFILE:-$HOME/.awh/keypass}"
NS_SUFFIX="${NS_SUFFIX:-envydia}" # realms live at gno.land/r/<address>/<suffix>/<realm>
GAS_WANTED="${GAS_WANTED:-50000000}"
GAS_FEE="${GAS_FEE:-100000ugnot}"
MAX_DEPOSIT="${MAX_DEPOSIT:-20000000ugnot}"
TEST_OPERATOR="g1dacx2unpw3hhyh6lta047h6lta047h6l7tdt3w"
ORDER=(records facilities aria badges archive casefile)

root="$(cd "$(dirname "$0")/.." && pwd)"
addr="$(gnokey list | awk -v k="$KEY" '$2==k {for(i=1;i<=NF;i++) if($i=="addr:") {print $(i+1); exit}}' | tr -d ',')"
[ -n "$addr" ] || { echo "deploy: no key named $KEY in gnokey" >&2; exit 1; }
ns="gno.land/r/$addr/$NS_SUFFIX"
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT

echo "deploy: $KEY ($addr) -> $CHAINID, namespace $ns"
mkdir -p "$root/deployments"
out="$root/deployments/$CHAINID.json"
entries=()

for name in "${ORDER[@]}"; do
  src="$root/gno/r/ariawashere/$name"
  dst="$build/$name"
  mkdir -p "$dst"
  find "$src" -maxdepth 1 -type f \( -name '*.gno' ! -name '*_test.gno' -o -name 'gnomod.toml' \) -exec cp {} "$dst/" \;
  sed -i -e "s#gno.land/r/ariawashere/#$ns/#g" -e "s#$TEST_OPERATOR#$addr#g" "$dst"/*
  pkgpath="$ns/$name"

  echo "deploy: addpkg $pkgpath"
  result="$(gnokey maketx addpkg \
    -pkgpath "$pkgpath" -pkgdir "$dst" \
    -gas-fee "$GAS_FEE" -gas-wanted "$GAS_WANTED" -max-deposit "$MAX_DEPOSIT" \
    -broadcast -chainid "$CHAINID" -remote "$REMOTE" \
    -insecure-password-stdin "$KEY" < "$PASSFILE" 2>&1)" || { echo "$result" >&2; exit 1; }
  echo "$result" | grep -E "OK!|HEIGHT|GAS USED|TX HASH" | sed 's/^/  /'
  hash="$(echo "$result" | awk '/TX HASH/ {print $NF}')"
  height="$(echo "$result" | awk '/HEIGHT/ {print $NF}')"
  entries+=("    \"$name\": {\"pkgpath\": \"$pkgpath\", \"tx\": \"$hash\", \"height\": $height}")
done

{
  echo "{"
  echo "  \"chainid\": \"$CHAINID\","
  echo "  \"remote\": \"$REMOTE\","
  echo "  \"operator\": \"$addr\","
  echo "  \"deployedAt\": \"$(date -u +%Y-%m-%dT%H:%M:%SZ)\","
  echo "  \"realms\": {"
  (IFS=$'\n'; echo "${entries[*]}" | sed '$!s/$/,/')
  echo "  }"
  echo "}"
} > "$out"
echo "deploy: wrote ${out#$root/}"
