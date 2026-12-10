#!/usr/bin/env bash
# Adds ARIA Was Here to an existing Lightsail box that already runs Caddy (the Detour / TNH server).
# Own folder, own port (5188), own systemd service (awh); it only APPENDS a Caddy site block.
#
#   bash /opt/aria-was-here/deploy/lightsail-add.sh aria-was-here.54-255-109-186.sslip.io
#
# It installs gnokey (official v1.8.1 release, checksum-verified) and creates a NEW testnet key on the
# server. The key's recovery phrase stays on the server. API keys are not handled here: you add them to .env.
set -euo pipefail
DOMAIN="${1:?usage: bash lightsail-add.sh <domain>}"
APP=/opt/aria-was-here
PORT=5188
SERVICE=awh
GNO_VERSION=v1.8.1
KEYDIR="$HOME/.awh"

command -v caddy >/dev/null || { echo "Caddy isn't installed: this script expects the Detour-style server."; exit 1; }
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ss -ltn | grep -q ":$PORT " && ! systemctl is-active --quiet "$SERVICE"; then
  echo "Port $PORT is already used by another app."; exit 1
fi
[ -d "$APP/.git" ] || { sudo mkdir -p "$APP" && sudo chown "$USER":"$USER" "$APP" && git clone https://github.com/tomcode1000/aria-was-here.git "$APP"; }

# gnokey, checksum-verified
if ! command -v gnokey >/dev/null; then
  tmp="$(mktemp -d)"; base="https://github.com/gnolang/gno/releases/download/$GNO_VERSION"
  curl -fsSL -o "$tmp/CHECKSUMS.txt" "$base/CHECKSUMS.txt"
  curl -fsSL -o "$tmp/gnokey_linux_amd64" "$base/gnokey_linux_amd64"
  (cd "$tmp" && grep " gnokey_linux_amd64$" CHECKSUMS.txt | sha256sum -c -)
  sudo install -m755 "$tmp/gnokey_linux_amd64" /usr/local/bin/gnokey
  rm -rf "$tmp"
fi

# the server's own operator key
umask 077; mkdir -p "$KEYDIR"
if ! gnokey list 2>/dev/null | grep -q " awh-server "; then
  head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$KEYDIR/keypass"
  { cat "$KEYDIR/keypass"; cat "$KEYDIR/keypass"; } | gnokey add awh-server --insecure-password-stdin > "$KEYDIR/key-created.txt" 2>&1
fi
chmod 600 "$KEYDIR"/*
ADDR="$(gnokey list | awk '$2=="awh-server" {for(i=1;i<=NF;i++) if($i=="addr:") {print $(i+1); exit}}' | tr -d ',')"

if [ ! -f "$APP/.env" ]; then
  cat > "$APP/.env" <<ENV
DEEPSEEK_API_KEY=
FISH_AUDIO_API_KEY=
PORT=$PORT
GNOKEY_NAME=awh-server
GNOKEY_PASSFILE=$KEYDIR/keypass
GNO_OPERATOR=$ADDR
ENV
fi
chmod 600 "$APP/.env"

sudo tee /etc/systemd/system/$SERVICE.service >/dev/null <<UNIT
[Unit]
Description=ARIA Was Here (game)
After=network-online.target

[Service]
User=$USER
WorkingDirectory=$APP
ExecStart=/usr/bin/node server/index.js
Restart=always
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
UNIT

if ! grep -q "^$DOMAIN" /etc/caddy/Caddyfile; then
  sudo cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%s)"
  sudo tee -a /etc/caddy/Caddyfile >/dev/null <<CADDY

$DOMAIN {
  encode gzip
  reverse_proxy 127.0.0.1:$PORT
}
CADDY
fi
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl daemon-reload
sudo systemctl enable --now $SERVICE
sudo systemctl reload caddy

echo
echo "Installed. The server's operator address is:"
echo "  $ADDR"
echo "Next:"
echo "  1) fund that address at https://faucet.gno.land (Onyx)"
echo "  2) nano $APP/.env   # paste DEEPSEEK_API_KEY and FISH_AUDIO_API_KEY, save"
echo "  3) the current operator hands the role over: scripts/hand-over.sh $ADDR"
echo "  4) sudo systemctl restart $SERVICE   then open https://$DOMAIN"
