#!/usr/bin/env bash
# EDGE SCM - install or update on Ubuntu Server 24.04 LTS (recommended for EDGE's office server).
#
#   sudo ./install.sh            first install, or update after unpacking a new version over this folder
#
# What it does (and what it changes on the server):
#   1. Installs PostgreSQL 16 from Ubuntu, and creates the "edge" database and user (first install only).
#   2. Copies the program to /opt/edge-scm and writes /etc/edge-scm/edge.env (readable by root and edge only).
#   3. HTTPS: uses certificate files you give it, or creates a self-signed one for testing.
#   4. Creates or upgrades the database tables.
#   5. Installs the "edge-scm" system service (starts at boot, restarts if it stops).
#   6. Opens port 443 in the firewall (ufw) if ufw is active.
#   7. Schedules a nightly backup at 01:30 (database + stored drawings and photos).
# Running it again keeps settings and data, upgrades the database and restarts the service.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP=/opt/edge-scm
ETC=/etc/edge-scm
DATA=/var/lib/edge-scm
BACKUPS=/var/backups/edge-scm
say() { printf '\033[36m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m%s\033[0m\n' "$*"; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Run with sudo: sudo ./install.sh"
[ -x "$HERE/node/bin/node" ] || fail "node/bin/node is missing. Unpack the whole package, then run install.sh from inside it."

say "Installing PostgreSQL (if needed)..."
if ! command -v psql >/dev/null || ! command -v rsync >/dev/null; then apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y -q postgresql rsync; fi
systemctl enable --now postgresql >/dev/null

id edge >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin edge
mkdir -p "$APP" "$ETC" "$DATA/files" "$BACKUPS" /var/log/edge-scm
# Templates the office filled in are kept on updates.
rsync -a --delete --exclude config --exclude templates "$HERE/" "$APP/"
[ -d "$APP/templates" ] || cp -r "$HERE/templates" "$APP/templates"
chown -R edge:edge "$DATA" "$BACKUPS" /var/log/edge-scm "$APP/templates"

if [ ! -f "$ETC/edge.env" ]; then
  say "First install: setting up the database."
  if sudo -u postgres psql -tAc "select 1 from pg_roles where rolname='edge'" | grep -q 1; then
    fail "A database user 'edge' already exists but $ETC/edge.env is missing. Restore edge.env from your backup."
  fi
  DBPASS="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "CREATE ROLE edge LOGIN PASSWORD '$DBPASS'"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "CREATE DATABASE edge OWNER edge ENCODING 'UTF8' TEMPLATE template0"
  read -rp "Company name to show in the system [EDGE SCM Building Contracting]: " ORG; ORG="${ORG:-EDGE SCM Building Contracting}"
  read -rp "Web address people will use, e.g. edge.yourcompany.ae [$(hostname -f)]: " NAME; NAME="${NAME:-$(hostname -f)}"
  read -rp "Certificate file (PEM, full chain) - press Enter to create a self-signed one for testing: " CERT
  if [ -n "$CERT" ]; then
    read -rp "Private key file (PEM): " KEY
    install -m 0640 -o root -g edge "$CERT" "$ETC/cert.pem"; install -m 0640 -o root -g edge "$KEY" "$ETC/key.pem"
  else
    openssl req -x509 -newkey rsa:3072 -nodes -days 1095 -subj "/CN=$NAME" -addext "subjectAltName=DNS:$NAME" -keyout "$ETC/key.pem" -out "$ETC/cert.pem" 2>/dev/null
    chown root:edge "$ETC/key.pem" "$ETC/cert.pem"; chmod 0640 "$ETC/key.pem" "$ETC/cert.pem"
    echo "Created a self-signed certificate for $NAME. Browsers will warn until you install a proper one (e.g. Let's Encrypt)."
  fi
  cat > "$ETC/edge.env" <<CONF
# EDGE SCM settings. Keep this file private: it contains the database password.
NODE_ENV=production
DATABASE_URL=postgres://edge:$DBPASS@localhost:5432/edge
PORT=443
HOST=0.0.0.0
TLS_CERT_FILE=$ETC/cert.pem
TLS_KEY_FILE=$ETC/key.pem
WEB_DIR=$APP/app/web
ORG_NAME="$ORG"
SESSION_TTL_HOURS=12
FILES_DIR=$DATA/files
PUBLIC_URL=https://$NAME
# Two-step sign-in for everyone: set to true before opening the system to the internet.
REQUIRE_2FA=false
# Email alerts through your mail server (Microsoft 365: smtp.office365.com, port 587).
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
BACKUP_DIR=$BACKUPS
BACKUP_KEEP_DAYS=30
# Optional second copy of every backup, e.g. a mounted NAS folder: BACKUP_COPY_TO=/mnt/nas/edge-backups
BACKUP_COPY_TO=
CONF
  chown root:edge "$ETC/edge.env"; chmod 0640 "$ETC/edge.env"
else
  say "Existing settings found ($ETC/edge.env): keeping them."
fi

cat > /usr/local/bin/edge <<WRAP
#!/bin/sh
cd $APP && exec sudo -u edge $APP/node/bin/node --env-file=$ETC/edge.env $APP/app/edge-cli.mjs "\$@"
WRAP
chmod 0755 /usr/local/bin/edge

systemctl stop edge-scm 2>/dev/null || true
say "Creating / upgrading the database tables..."
edge migrate || fail "Database upgrade failed. Nothing else was changed. Send the message above to support."

cat > /etc/systemd/system/edge-scm.service <<UNIT
[Unit]
Description=EDGE SCM construction system
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=edge
WorkingDirectory=$DATA
ExecStart=$APP/node/bin/node --env-file=$ETC/edge.env $APP/app/start-server.mjs
Restart=always
RestartSec=10
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=$DATA /var/log/edge-scm

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now edge-scm
sleep 3
systemctl is-active --quiet edge-scm || fail "The service did not start. See: journalctl -u edge-scm -n 50"

if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow 443/tcp >/dev/null; say "Firewall: port 443 opened."; fi

install -m 0755 "$APP/backup.sh" /usr/local/sbin/edge-scm-backup
echo "30 1 * * * root /usr/local/sbin/edge-scm-backup >> /var/log/edge-scm/backup.log 2>&1" > /etc/cron.d/edge-scm-backup
say "Daily backup scheduled at 01:30 (/etc/cron.d/edge-scm-backup)."

URL="$(grep '^PUBLIC_URL=' "$ETC/edge.env" | cut -d= -f2-)"
printf '\n\033[32mEDGE SCM is running: %s\033[0m\n\n' "$URL"
cat <<NEXT
Next steps:
  1. Create the first administrator:      sudo edge create-admin you@yourcompany.ae "Your Name"
  2. Load your data from the templates:   sudo edge import $APP/templates --dry-run   then without --dry-run
  3. Open $URL from an office PC and sign in.
  4. Before opening port 443 to the internet: set REQUIRE_2FA=true and SMTP_* in $ETC/edge.env,
     then: sudo systemctl restart edge-scm
See README-SERVER-LINUX.txt for backups, restore and updates.
NEXT
