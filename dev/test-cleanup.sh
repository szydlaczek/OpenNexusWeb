#!/usr/bin/env bash
# Force failures before Compose, both during and after credential generation.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
export PATH="$sandbox:$PATH" sandbox
cat >"$sandbox/docker" <<'SH'
#!/bin/bash
touch "$sandbox/docker-called"
exit 1
SH
chmod +x "$sandbox/docker"
for command in openssl python3; do
  cat >"$sandbox/$command" <<'SH'
#!/bin/bash
set -eu
[[ $PWD == /tmp/web02.* ]]
echo "$PWD" >"$sandbox/path"
if [[ $0 == */python3 ]]; then
  touch password admin-password web-realm.json
else
  [[ -s password && -s admin-password && -s web-realm.json && -s env ]]
  [[ $(stat -c %a .) == 700 && $(stat -c %a admin-password) == 600 ]]
  ! cmp -s password admin-password || exit 1
  touch tls.key
fi
exit 42
SH
  chmod +x "$sandbox/$command"
  status=0
  bash "$here/start.sh" "$sandbox" || status=$?
  [[ $status == 42 && ! -e $(cat "$sandbox/path") && ! -e "$sandbox/docker-called" ]]
  echo "Cleaned up after $command failure"
done

# The migration loop also uses a project name. Teardown must still target the original stack.
unlink "$sandbox/python3"
unlink "$sandbox/openssl"
cat >"$sandbox/docker" <<'SH'
#!/bin/bash
set -eu
[[ $1 == compose && $2 == -p && $3 == web02-* ]]
echo "$3 ${6} ${7}" >>"$sandbox/commands"
SH
cat >"$sandbox/dotnet" <<'SH'
#!/bin/bash
if [[ $1 == run ]]; then exit 42; fi
SH
chmod +x "$sandbox/dotnet"
status=0
bash "$here/start.sh" "$sandbox" || status=$?
[[ $status == 42 ]]
read -r stack action flag <"$sandbox/commands"
[[ $action == up && $flag == -d && $(tail -1 "$sandbox/commands") == "$stack down -v" ]]
echo "Teardown targets the original disposable stack after migrations"
