#!/usr/bin/env bash
# Production shell and disposable identity provider only. No API or database.
set -euo pipefail
umask 077
dir=$(mktemp -d)
cleanup() {
  if [[ -n ${kc:-} ]]; then docker rm -f "$kc" >/dev/null; fi
  if [[ -n ${web:-} ]]; then docker rm -f "$web" >/dev/null; fi
  rm -rf "$dir"
}
trap cleanup EXIT
base=https://127.0.0.1:18443
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 \
  -addext subjectAltName=IP:127.0.0.1 -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
openssl rand -hex 24 >"$dir/password"
cat >"$dir/realm.json" <<JSON
{"realm":"sample","enabled":true,"clients":[{
  "clientId":"panel","publicClient":true,"standardFlowEnabled":true,
  "implicitFlowEnabled":false,"directAccessGrantsEnabled":false,
  "redirectUris":["$base/callback"],"webOrigins":["$base"],
  "attributes":{"pkce.code.challenge.method":"S256","post.logout.redirect.uris":"$base/customers"}
}],"users":[{"username":"tester","enabled":true,"firstName":"Demo","lastName":"Reader",
  "email":"reader@example.test","emailVerified":true,
  "credentials":[{"type":"password","temporary":false,"value":"$(cat "$dir/password")"}]}]}
JSON
echo '{"enabled":true,"realm":"sample","clientId":"panel"}' >"$dir/staging.json"
# Parent stays 0700. Only the mounted files need to be readable by container users.
chmod 644 "$dir"/*.pem "$dir"/*.json
web=$(docker run -d --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  -v "$dir/staging.json:/srv/web/staging.json:ro" -p 127.0.0.1::8080 "$1")
kc=$(docker run -d --log-driver none -p 127.0.0.1::8443 \
  -v "$dir/realm.json:/opt/keycloak/data/import/sample-realm.json:ro" \
  -v "$dir/key.pem:/key.pem:ro" -v "$dir/cert.pem:/cert.pem:ro" \
  quay.io/keycloak/keycloak:26.4.7 start-dev --import-realm --hostname="$base/auth" \
  --http-relative-path=/auth --http-enabled=false --https-certificate-file=/cert.pem --https-certificate-key-file=/key.pem)
address=$(docker port "$kc" 8443/tcp)
curl --silent --fail --noproxy '*' --cacert "$dir/cert.pem" \
  --retry 60 --retry-delay 2 --retry-all-errors --max-time 4 --output /dev/null \
  "https://$address/auth/realms/sample/.well-known/openid-configuration" || { echo "Keycloak HTTPS readiness failed" >&2; exit 1; }
node runtime/staging.cjs "$dir" "$base" "$(docker port "$web" 8080/tcp)" "$address"
