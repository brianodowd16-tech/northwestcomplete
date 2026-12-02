#!/usr/bin/env bash
# Gives every staff member a firstname.surname username and the starter password 1234,
# which they must change at their next sign-in. Prints everyone's username. Run once on the server.
set -euo pipefail
cd /opt/complete/deploy/hostinger
docker compose --env-file ../../.env run --rm migrate pnpm --filter @round/db exec tsx src/scripts/staff-logins.ts
