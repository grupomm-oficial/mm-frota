#!/usr/bin/env bash
set -euo pipefail
# Only used by CI against its disposable fixture database.
[[ "$PGDATABASE" == mm_frota_fixture && "$PGHOST" == 127.0.0.1 ]] || exit 1
tmp=$(mktemp -d)
trap 'rm -f "$tmp/a" "$tmp/b"; rmdir "$tmp"' EXIT
race() {
  local a="$1" b="$2" expected="$3" sa=0 sb=0
  psql -v ON_ERROR_STOP=1 -c "begin; $a; select pg_sleep(1); commit;" >"$tmp/a" 2>&1 &
  local pa=$!
  psql -v ON_ERROR_STOP=1 -c "begin; $b; select pg_sleep(1); commit;" >"$tmp/b" 2>&1 &
  local pb=$!
  wait "$pa" || sa=$?
  wait "$pb" || sb=$?
  if [[ "$sa" == 0 && "$sb" != 0 ]]; then grep -q "$expected" "$tmp/b"
  elif [[ "$sb" == 0 && "$sa" != 0 ]]; then grep -q "$expected" "$tmp/a"
  else cat "$tmp/a" "$tmp/b"; exit 1; fi
}
base='insert into mm_frota_ops.operations(kind,id,vehicle_id,driver_id,store_id,status,start_km,start_at) values'
race "$base ('route','race-v-route','v3','d1','s1','em_andamento',500,now())" "$base ('maintenance','race-v-maintenance','v3',null,'s1','em_andamento',500,now())" one_open_vehicle
psql -v ON_ERROR_STOP=1 -c "delete from mm_frota_ops.operations where id in ('race-v-route','race-v-maintenance');"
race "$base ('route','race-d-v3','v3','d1','s1','em_andamento',500,now())" "$base ('route','race-d-v4','v4','d1','s1','em_andamento',500,now())" one_open_driver
echo 'Concurrent vehicle and driver reservation fixtures passed'
