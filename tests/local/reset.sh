#!/bin/bash
PROJECT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
P="psql -h /tmp -p 54329 -U postgres -q"
pkill -f "postgrest pgrst.conf"; pkill -f "node server.mjs"; sleep 0.5
$P -c "drop database if exists dt" && $P -c "create database dt" && $P -d dt -f $PROJECT_DIR/tests/local/stub_auth.sql >/dev/null 2>&1
$P -d dt -v ON_ERROR_STOP=1 -f $PROJECT_DIR/supabase/schema.sql || exit 1
cd "$(dirname "$0")"
nohup postgrest pgrst.conf > pgrst.log 2>&1 &
nohup node server.mjs $PROJECT_DIR > server.log 2>&1 &
sleep 1.5; echo reset-ok
