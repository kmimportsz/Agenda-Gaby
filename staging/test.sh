#!/usr/bin/env bash
set -euo pipefail
export GABY_DATABASE="trial$(date +%s%N)"
GABY_DATABASE=postgres node --input-type=module -e "import {pool} from './staging/base.mjs';await pool.query('create database $GABY_DATABASE'); await pool.end()"
node staging/verify.mjs
GABY_SOCKET="${GABY_SOCKET:-/workspace/work}" node staging/preservation.mjs
