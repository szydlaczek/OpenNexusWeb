#!/usr/bin/env bash
# Run from the repository root after the production build.
set -euo pipefail
assets=dist/open-nexus-web/browser
if grep -Fq -e '127.0.0.1:4200' -e 'localhost:8443' "$assets"/*.js; then
  echo 'Local development endpoint found in the production bundle' >&2
  exit 1
fi
image=$(docker build -q .)
container=$(docker run -d --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
  --cap-drop ALL --security-opt no-new-privileges -p 127.0.0.1::8080 "$image")
trap 'docker rm -f "$container" >/dev/null' EXIT
address=$(docker port "$container" 8080/tcp)
[[ $address =~ ^127\.0\.0\.1:[0-9]+$ ]]
base="http://$address"
fetch() { curl --noproxy '*' --max-time 5 -fsS "$base/$1"; }

# Docker can publish the port before the Nginx worker accepts connections.
curl --noproxy '*' --retry 5 --retry-all-errors --retry-delay 1 --max-time 5 -fsS -o /dev/null "$base/"
fetch '' | cmp "$assets/index.html" -
for route in customers contacts activities opportunities pipelines search callback; do
  fetch "$route" | cmp "$assets/index.html" -
done
for file in "$assets"/main-*.js "$assets"/chunk-*.js "$assets"/styles-*.css; do
  fetch "${file##*/}" | cmp "$file" -
done
for path in api api/customers auth auth/realms/web missing.js main.js.map package.json; do
  code=$(curl --noproxy '*' --max-time 5 -sS -o /dev/null -w '%{http_code}' "$base/$path")
  if [[ $code != 404 ]]; then
    echo "Expected 404 for /$path, got $code" >&2
    exit 1
  fi
done
echo 'Static runtime passed on loopback: SPA routes, production assets and reserved paths'

if [[ ${1:-} == --browser ]]; then
  node runtime/check-browser.cjs "$base"
  bash runtime/staging-smoke.sh "$image" "${2:-}"
fi
