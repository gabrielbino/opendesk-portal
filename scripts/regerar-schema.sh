#!/usr/bin/env bash
# Regera scripts/bootstrap/schema.sql (dump do schema vigente) a partir do schema anterior + as
# migrações idempotentes em server/scripts/*/apply-schema.mjs. `DEFAULT (now())` sai como
# `DEFAULT CURRENT_TIMESTAMP` (mesmo efeito no MySQL; o TiDB não aceita a forma com expressão).
#
#   MYSQL_URL=mysql://root:dev@127.0.0.1:3306 bash scripts/regerar-schema.sh
#
# Usa um banco temporário (opendesk_schema_tmp), que é recriado a cada execução. Precisa de `mysql` e
# `mysqldump` no PATH (ou MYSQL_BIN apontando para a pasta deles).
set -euo pipefail
URL="${MYSQL_URL:-mysql://root:dev@127.0.0.1:3306}"
BIN="${MYSQL_BIN:+$MYSQL_BIN/}"
re='^mysql://([^:]+):([^@]*)@([^:/]+):?([0-9]*)'
[[ "$URL" =~ $re ]] || { echo "MYSQL_URL inválida"; exit 1; }
U="${BASH_REMATCH[1]}"; P="${BASH_REMATCH[2]}"; H="${BASH_REMATCH[3]}"; PORT="${BASH_REMATCH[4]:-3306}"
DB=opendesk_schema_tmp
my() { "${BIN}mysql" --default-character-set=utf8mb4 -h"$H" -P"$PORT" -u"$U" -p"$P" "$@" 2>/dev/null; }
cd "$(dirname "$0")/.."
my -e "DROP DATABASE IF EXISTS $DB; CREATE DATABASE $DB CHARACTER SET utf8mb4 COLLATE utf8mb4_bin"
my "$DB" < scripts/bootstrap/schema.sql
for f in server/scripts/*/apply-schema.mjs; do
  DATABASE_URL="$URL/$DB" node "$f" > /dev/null || { echo "falhou: $f"; exit 1; }
done
"${BIN}mysqldump" --default-character-set=utf8mb4 -h"$H" -P"$PORT" -u"$U" -p"$P" --no-data --skip-comments --skip-add-drop-table \
  --skip-set-charset --set-gtid-purged=OFF "$DB" 2>/dev/null \
  | sed -E 's/ AUTO_INCREMENT=[0-9]+//; s/DEFAULT \(now\(\)\)/DEFAULT CURRENT_TIMESTAMP/g' \
  | tr -d '\r' > scripts/bootstrap/schema.sql.tmp
{ echo "SET NAMES utf8mb4;"; cat scripts/bootstrap/schema.sql.tmp; } > scripts/bootstrap/schema.sql
rm scripts/bootstrap/schema.sql.tmp
my -e "DROP DATABASE $DB"
echo "schema.sql: $(grep -c 'CREATE TABLE' scripts/bootstrap/schema.sql) tabelas"
