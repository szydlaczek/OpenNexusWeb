#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
api=$(cd "${1:?Pass the path to OpenNexusApi/api}" && pwd)
DEV_DIR=$(mktemp -d /tmp/web02.XXXXXXXX)
trap 'rm -rf -- "$DEV_DIR"' EXIT
export DEV_DIR
cd "$DEV_DIR"
python3 "$here/realm.py"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost \
  -addext subjectAltName=DNS:localhost -keyout tls.key -out tls.crt 2>/dev/null
# Non-root Keycloak reads individual mounts. Their parent stays mode 0700.
chmod 644 tls.key tls.crt web-realm.json
set -a
source ./env
set +a
compose_project=web02-${DEV_DIR##*.}
stack() { docker compose -p "${compose_project,,}" -f "$here/compose.yaml" "$@"; }
trap 'stack down -v || true; rm -rf -- "$DEV_DIR"' EXIT
stack up -d
echo "Local state: $DEV_DIR"
cd "$api"
export ASPNETCORE_ENVIRONMENT=Development
export ConnectionStrings__Postgres="Host=127.0.0.1;Port=15432;Database=web;Username=postgres;Password=$LOCAL_PASSWORD"
export ConnectionStrings__RabbitMq="amqp://web:$LOCAL_PASSWORD@127.0.0.1:15672/"
export Authentication__Schemes__Bearer__Authority=https://localhost:8443/realms/web
export Authentication__Schemes__Bearer__Audience=opennexus-api
export Authentication__Schemes__Bearer__ValidAudience=opennexus-api
export Directory__ProvisioningAdministrators__0__Issuer=$Authentication__Schemes__Bearer__Authority
dotnet tool restore
dotnet build src/Host/OpenNexusApi
export SSL_CERT_FILE="$DEV_DIR/tls.crt"
for module in Operations Directory Customers Metadata Contacts Activities Sales Integrations; do
  project=src/Modules/$module
  if [[ $module == Operations ]]; then project=src/Platform/OpenNexus.Platform.Persistence; fi
  dotnet ef database update --no-build --project "$project" --startup-project src/Host/OpenNexusApi --context "${module}DbContext"
done
dotnet run --no-build --no-launch-profile --project src/Host/OpenNexusApi --urls http://127.0.0.1:5080
