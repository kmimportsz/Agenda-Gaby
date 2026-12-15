#!/usr/bin/env bash
set -euo pipefail
npm run build:stage
export GABY_DATABASE="trial$(date +%s%N)" PORT="${PORT:-3131}"
GABY_DATABASE=postgres node --input-type=module -e "import {pool} from './staging/base.mjs';await pool.query('create database $GABY_DATABASE'); await pool.end()"
node staging/server.mjs &
server=$!
trap 'kill "$server"' EXIT
sleep 1
node staging/browser.mjs
