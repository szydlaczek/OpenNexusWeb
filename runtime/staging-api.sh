# Sourced by staging-smoke.sh. The API image and EF tools use the pinned Release build.
# Same lifecycle as api/ci/smoke-image.sh, with a real HTTPS authority and Directory seed.
image="opennexus-api:$name"
source "$dir/env"
docker run -d --name "$name-pg" --network "$name" --network-alias pg \
  -e POSTGRES_USER=web -e POSTGRES_PASSWORD="$LOCAL_PASSWORD" postgres:17-alpine >/dev/null
docker run -d --name "$name-mq" --network "$name" --network-alias mq \
  -e RABBITMQ_DEFAULT_USER=web -e RABBITMQ_DEFAULT_PASS="$LOCAL_PASSWORD" rabbitmq:4-alpine >/dev/null
(
  cd "$stack"
  [[ $(git rev-parse HEAD) == 8e39a55cfdcf2c4499b225c2c7063efcbafdac41 ]]
  dotnet tool restore
  dotnet build src/Host/OpenNexusApi -c Release
  bash image/build.sh "$image"
  export ASPNETCORE_ENVIRONMENT=Development DOTNET_ENVIRONMENT=Development LocalInfrastructure__Enabled=false
  export ConnectionStrings__Postgres='Host=127.0.0.1;Port=1;Database=web;Username=web'
  export ConnectionStrings__RabbitMq='amqp://127.0.0.1:1/'
  for module in Operations Directory Customers Metadata Contacts Activities Sales Integrations; do
    project=src/Modules/$module
    if [[ $module == Operations ]]; then project=src/Platform/OpenNexus.Platform.Persistence; fi
    dotnet ef migrations script --no-build -c "${module}DbContext" --configuration Release \
      --project "$project" --startup-project src/Host/OpenNexusApi --output "$dir/$module.sql"
    docker exec -i "$name-pg" psql -Xq -v ON_ERROR_STOP=1 -U web -d web < "$dir/$module.sql"
  done
)
echo 'Applied eight EF migration sets'
timeout 60 bash -c 'until docker exec "$1" rabbitmq-diagnostics -q check_running; do sleep 2; done' _ "$name-mq"

# Separate disposable webhook encryption key and TLS trust, outside both image contexts.
mkdir "$dir/my"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=webhook.invalid \
  -keyout "$dir/keyring.key" -out "$dir/keyring.crt" 2>/dev/null
thumb=$(openssl x509 -in "$dir/keyring.crt" -fingerprint -sha1 -noout | cut -d= -f2 | tr -d :)
openssl pkcs12 -export -inkey "$dir/keyring.key" -in "$dir/keyring.crt" -passout pass: -out "$dir/my/$thumb.pfx"
cat "$dir/cert.pem" "$dir/keyring.crt" > "$dir/trust.pem"
chmod 755 "$dir/my"
chmod 444 "$dir/trust.pem" "$dir/my/$thumb.pfx"
# Shared loopback makes the browser issuer reachable unchanged inside the API container.
issuer="$base/auth/realms/web"
args=(--network "container:$kc" --log-driver none -e ASPNETCORE_ENVIRONMENT=Staging -e ASPNETCORE_HTTP_PORTS=18080
  -e "ConnectionStrings__Postgres=Host=pg;Database=web;Username=web;Password=$LOCAL_PASSWORD"
  -e "ConnectionStrings__RabbitMq=amqp://web:$LOCAL_PASSWORD@mq:5672/"
  -e Authentication__Schemes__Bearer__Authority="$issuer"
  -e Authentication__Schemes__Bearer__Audience=opennexus-api
  -e Authentication__Schemes__Bearer__ValidAudience=opennexus-api
  -e Directory__ProvisioningAdministrators__0__Issuer="$issuer"
  -e Directory__ProvisioningAdministrators__0__Subject="$Directory__ProvisioningAdministrators__0__Subject"
  -v "$dir/my:/home/app/.dotnet/corefx/cryptography/x509stores/my:ro"
  -v "$dir/trust.pem:/trust.pem:ro" -e SSL_CERT_FILE=/trust.pem
  -e Webhooks__KeyEncryptionCertificateThumbprint="$thumb"
  -e Webhooks__KeyRingPath=/keys --tmpfs /keys:uid=1654,gid=1654,mode=0700)
docker run --rm --name "$name-setup" "${args[@]}" "$image" resources setup >"$dir/setup.log" 2>&1 ||
  { echo 'Wolverine setup failed'; exit 1; }
echo 'Wolverine resources setup passed'
docker run -d --name "$name-api" "${args[@]}" "$image" >/dev/null
curl --silent --fail --noproxy '*' --retry 30 --retry-delay 1 --retry-all-errors --max-time 3 \
  -o /dev/null http://127.0.0.1:5080/health/ready || { echo 'API readiness failed'; exit 1; }
