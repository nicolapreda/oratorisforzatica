#!/bin/sh
# Aggiornamento automatico: se su GitHub c'è una versione nuova, la scarica e riavvia il gestionale.
# Va lanciato ogni due minuti dal server (vedi README).
set -e
cd "$(dirname "$0")/.."
RAMO=${RAMO:-claude/inspiring-hypatia-hde5cd}
git fetch -q origin "$RAMO"
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] && exit 0
echo "$(date '+%F %T') aggiorno a $(git rev-parse --short FETCH_HEAD)"
git merge -q --ff-only FETCH_HEAD
# Lanciato dall'utente normale: docker richiede sudo.
if [ "$(id -u)" = 0 ]; then docker compose up -d --build; else sudo -n docker compose up -d --build; fi
echo "$(date '+%F %T') fatto"
