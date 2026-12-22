#!/bin/bash
# Prints fresh random secrets. Copy them into .env.n8n and into the Convex deployment
# (npx convex env set ...). Never commit the output.
set -euo pipefail

echo "N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)"
echo "LENDLOOP_CONVEX_TO_N8N_SECRET=$(openssl rand -hex 32)"
echo "LENDLOOP_N8N_TO_CONVEX_SECRET=$(openssl rand -hex 32)"
