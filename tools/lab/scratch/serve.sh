#!/bin/bash
# (re)build and (re)start the local copy of the site on port 3111
cd /home/claude/framework-labs
export NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy-anon-key SUPABASE_SERVICE_ROLE_KEY=dummy-service-key NEXT_TELEMETRY_DISABLED=1
[ -f /tmp/next.pid ] && kill "$(cat /tmp/next.pid)" 2>/dev/null
sleep 1
if [ "$1" != "nobuild" ]; then timeout 280 node node_modules/next/dist/bin/next build 2>&1 | grep -E "Compiled|rror|/create" | grep -v "api-keys\|projects/create\|scenarios/create\|share/create\|teams/create" | head -8; fi
nohup node node_modules/next/dist/bin/next start -p 3111 > /tmp/next-start.log 2>&1 &
echo $! > /tmp/next.pid
for i in $(seq 1 30); do curl -s -o /dev/null http://localhost:3111/create && break; sleep 0.5; done
echo "serving, pid $(cat /tmp/next.pid)"
