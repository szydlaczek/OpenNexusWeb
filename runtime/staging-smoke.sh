#!/usr/bin/env bash
# Optional second argument is the pinned API source directory.
set -euo pipefail
umask 077
dir=$(mktemp -d /tmp/web-staging.XXXXXXXX)
name="stack-${dir##*.}"
name=${name,,}
stack=${2:-}
network=
kc=
web=
cleanup() {
  set +e
  if [[ -n ${network:-} ]]; then
    docker rm -fv "$name-api" "$name-setup" "$name-pg" "$name-mq" >/dev/null 2>&1 || true
    docker image rm "opennexus-api:$name" >/dev/null 2>&1 || true
  fi
  if [[ -n ${kc:-} ]]; then docker rm -fv "$kc" >/dev/null; fi
  if [[ -n ${web:-} ]]; then docker rm -fv "$web" >/dev/null; fi
  if [[ -n ${network:-} ]]; then docker network rm "$network" >/dev/null; fi
  rm -rf "$dir"
}
trap cleanup EXIT
base=https://127.0.0.1:18443
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 \
  -addext subjectAltName=IP:127.0.0.1 -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
here=$PWD
(cd "$dir" && python3 "$here/dev/realm.py")
ln -s cert.pem "$dir/tls.crt"
ports=(-p 127.0.0.1::18443)
if [[ -n $stack ]]; then
  network=$(docker network create "$name")
  ports=(--network "$name" -p 127.0.0.1:8443:18443 -p 127.0.0.1:5080:18080)
fi
echo '{"enabled":true,"realm":"web","clientId":"web"}' >"$dir/staging.json"
# Parent stays 0700. Only the mounted files need to be readable by container users.
chmod 644 "$dir"/*.pem "$dir"/*.json
web=$(docker run -d --name "$name-web" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  -v "$dir/staging.json:/srv/web/staging.json:ro" -p 127.0.0.1::8080 "$1")
kc=$(docker run -d --name "$name-keycloak" --log-driver none "${ports[@]}" \
  -v "$dir/web-realm.json:/opt/keycloak/data/import/web-realm.json:ro" \
  -v "$dir/key.pem:/key.pem:ro" -v "$dir/cert.pem:/cert.pem:ro" \
  quay.io/keycloak/keycloak:26.4.7 start-dev --import-realm --hostname="$base/auth" \
  --http-port=18081 --https-port=18443 --http-relative-path=/auth --http-enabled=false --https-certificate-file=/cert.pem --https-certificate-key-file=/key.pem)
address=$(docker port "$kc" 18443/tcp)
curl --silent --fail --noproxy '*' --cacert "$dir/cert.pem" \
  --retry 60 --retry-delay 2 --retry-all-errors --max-time 4 --output /dev/null \
  "https://$address/auth/realms/web/.well-known/openid-configuration" || { echo "Keycloak HTTPS readiness failed" >&2; exit 1; }
if [[ -n $stack ]]; then
  source runtime/staging-api.sh
  python3 dev/seed.py "$dir"
fi
node runtime/staging.cjs "$dir" "$base" "$(docker port "$web" 8080/tcp)" "$address" "${stack:+api}"
if [[ -n $stack ]]; then
  echo 'One post-smoke container memory sample (Web, Keycloak, API, PostgreSQL, RabbitMQ)'
  docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' "$web" "$kc" "$name-api" "$name-pg" "$name-mq"
fi
