#!/usr/bin/env bash
set -euo pipefail
umask 077
root=${FLOEGENCE_TEST_RUN_DIR:?}/connection-fixtures
reports=${FLOEGENCE_TEST_REPORTS:?}
alias_path=${FLOEGENCE_TEST_PROJECT_ROOT:?}/db${FLOEGENCE_TEST_RUN_DIR##*.}
mkdir "$root" "$root/home"
ln -s "$root" "$alias_path"
children=()
cleanup() {
  local child
  for child in "${children[@]:-}"; do
    [[ -n "$child" ]] || continue
    if kill -0 "$child" 2>/dev/null; then kill -TERM "$child"; fi
    wait "$child" || true
    if kill -0 "$child" 2>/dev/null; then echo "Process still running: $child" >> "$reports/fixture-cleanup.log"; return 1; fi
  done
  [[ $(readlink "$alias_path") == "$root" ]]
  unlink "$alias_path"
  rm -rf -- "$root"
  echo 'Fixture processes stopped; socket alias and data removed.' > "$reports/fixture-cleanup.log"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
read -r pgport mysqlport redisport < <(python3 -c 'import socket; sockets=[socket.socket() for index in range(3)]; [sock.bind(("127.0.0.1",0)) for sock in sockets]; print(*(sock.getsockname()[1] for sock in sockets))')
secret=$(openssl rand -hex 24)
printf '%s\n' "$secret" > "$root/password"
printf "ALTER USER 'root'@'localhost' IDENTIFIED BY '%s';\nCREATE USER 'fixture'@'127.0.0.1' IDENTIFIED BY '%s';\n" "$secret" "$secret" > "$root/init.sql"
printf 'bind 127.0.0.1\nport %s\nrequirepass %s\ndir %s\nsave ""\nappendonly no\n' "$redisport" "$secret" "$root" > "$root/redis.conf"
server=(env -i HOME="$root/home" TMPDIR="$root" PATH="$PATH" LANG=C)
GOWORK=off go build -o "$root/ssh-fixture" ./internal/projectaccess/testdata
"${server[@]}" initdb -D "$root/pg" -U fixture --auth=scram-sha-256 --pwfile="$root/password" --no-locale -E UTF8 > "$reports/pg-init.log" 2>&1
"${server[@]}" mysqld --no-defaults --datadir="$root/mysql" --initialize-insecure --log-error="$root/mysql-init.log"
"${server[@]}" postgres -D "$root/pg" -k "$alias_path" -h 127.0.0.1 -p "$pgport" > "$reports/postgres.log" 2>&1 & children+=("$!")
"${server[@]}" mysqld --no-defaults --datadir="$root/mysql" --port="$mysqlport" --bind-address=127.0.0.1 --socket="$alias_path/mysql.sock" --pid-file="$root/mysql.pid" --skip-log-bin --mysqlx=OFF --skip-name-resolve --init-file="$root/init.sql" --log-error="$reports/mysql.log" & children+=("$!")
"${server[@]}" redis-server "$root/redis.conf" > "$reports/redis.log" 2>&1 & children+=("$!")
(cd "$root" && exec "${server[@]}" ./ssh-fixture) > "$root/ssh-address" & children+=("$!")
for attempt in {1..100}; do
  for child in "${children[@]}"; do kill -0 "$child"; done
  if [[ -s "$root/ssh-address" ]] && grep -q 'ready to accept connections' "$reports/postgres.log" && grep -q 'ready for connections' "$reports/mysql.log" && grep -qi 'ready to accept connections' "$reports/redis.log"; then break; fi
  if [[ $attempt == 100 ]]; then exit 1; fi
  sleep .2
done
export REDEVEN_TEST_DATABASE_PORTS="$pgport,$mysqlport,$redisport"
ROOT_DIR=$PWD
source "$ROOT_DIR/scripts/ui_package_common.sh"
cd internal/envapp/ui_src
ui_pkg_run_pnpm run test:project-workspace
