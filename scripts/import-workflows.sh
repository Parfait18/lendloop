#!/bin/bash
# Imports the three LendLoop workflows into the running n8n container and activates them.
set -euo pipefail

compose="docker compose --env-file .env.n8n"

$compose exec -T n8n n8n import:workflow --separate --input=/workflows

for id in lendloopErrorWf1 lendloopNotify01 lendloopOverdue1; do
  # n8n 2.x+ publishes workflows; n8n 1.x falls back to update:workflow --active=true.
  $compose exec -T n8n n8n publish:workflow --id="$id" 2>/dev/null \
    || $compose exec -T n8n n8n update:workflow --id="$id" --active=true
done

$compose restart n8n
echo "Workflows imported and activated."
