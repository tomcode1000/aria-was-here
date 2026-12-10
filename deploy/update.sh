#!/usr/bin/env bash
# Pull the latest game from GitHub and restart it. On the server: bash /opt/aria-was-here/deploy/update.sh
set -euo pipefail
cd /opt/aria-was-here
git pull --ff-only
sudo systemctl restart awh
sudo systemctl --no-pager status awh | head -n 5
