#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="$ROOT_DIR/config"
EXAMPLE_CONFIG="$CONFIG_DIR/server.example.json"
LOCAL_CONFIG="$CONFIG_DIR/server.local.json"
SERVER_BIN="$ROOT_DIR/minecraft-mod-sync-server-linux-x64"
START_SCRIPT="$ROOT_DIR/start-server.sh"

read_json_string() {
  local file="$1"
  local key="$2"
  local fallback="$3"
  local value
  value="$(sed -nE "s/^[[:space:]]*\"$key\"[[:space:]]*:[[:space:]]*\"([^\"]*)\".*$/\\1/p" "$file" | head -n 1)"
  printf '%s\n' "${value:-$fallback}"
}

read_json_number() {
  local file="$1"
  local key="$2"
  local fallback="$3"
  local value
  value="$(sed -nE "s/^[[:space:]]*\"$key\"[[:space:]]*:[[:space:]]*([0-9]+).*$/\\1/p" "$file" | head -n 1)"
  printf '%s\n' "${value:-$fallback}"
}

json_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  printf '%s' "$value"
}

is_placeholder_mods_dir() {
  local value="${1:-}"
  [[ "$value" == "/path/to/minecraft/server/mods" || "$value" == "D:/minecraft/server/mods" ]]
}

replace_json_string() {
  local file="$1"
  local key="$2"
  local value
  value="$(json_escape "$3")"
  sed -E "s|^([[:space:]]*\"$key\"[[:space:]]*:[[:space:]]*)\"[^\"]*\"(.*)$|\\1\"$value\"\\2|" "$file"
}

replace_json_number() {
  local file="$1"
  local key="$2"
  local value="$3"
  sed -E "s|^([[:space:]]*\"$key\"[[:space:]]*:[[:space:]]*)[0-9]+(.*)$|\\1$value\\2|" "$file"
}

mkdir -p "$CONFIG_DIR"

if [[ ! -f "$LOCAL_CONFIG" ]]; then
  if [[ ! -f "$EXAMPLE_CONFIG" ]]; then
    cat > "$EXAMPLE_CONFIG" <<'JSON'
{
  "modsDir": "",
  "listenHost": "",
  "listenPort": 24454,
  "sharedToken": "replace-with-a-private-token",
  "curseForgeApiKey": "",
  "iceServers": [
    {
      "urls": [
        "stun:stun.l.google.com:19302",
        "stun:global.stun.twilio.com:3478"
      ]
    }
  ]
}
JSON
  fi
  cp "$EXAMPLE_CONFIG" "$LOCAL_CONFIG"
fi

current_host="$(read_json_string "$LOCAL_CONFIG" "listenHost" "")"
current_port="$(read_json_number "$LOCAL_CONFIG" "listenPort" "24454")"
current_mods_dir="$(read_json_string "$LOCAL_CONFIG" "modsDir" "")"
current_curseforge_key="$(read_json_string "$LOCAL_CONFIG" "curseForgeApiKey" "")"

echo "Minecraft Mod Sync Linux headless setup"
echo ""
echo "Current modsDir: ${current_mods_dir:-not set}"
while true; do
  if [[ -n "$current_mods_dir" ]] && ! is_placeholder_mods_dir "$current_mods_dir"; then
    printf "New modsDir [%s]: " "$current_mods_dir"
  else
    printf "New modsDir: "
  fi
  read -r mods_dir
  mods_dir="${mods_dir:-$current_mods_dir}"

  if [[ -z "$mods_dir" ]] || is_placeholder_mods_dir "$mods_dir"; then
    echo "modsDir must be the real Minecraft server mods directory."
    continue
  fi
  if [[ ! -d "$mods_dir" ]]; then
    echo "Directory does not exist: $mods_dir" >&2
    echo "Create the directory or enter the correct server mods path." >&2
    continue
  fi
  break
done

echo "Current listenHost: ${current_host:-IPv4+IPv6 dual stack}"
echo "Press Enter to use IPv4+IPv6 dual stack."
echo "Use 0.0.0.0 for IPv4-only, or :: for IPv6-only."
printf "New listenHost [IPv4+IPv6 dual stack]: "
read -r listen_host
listen_host="${listen_host:-}"

echo "Current listenPort: $current_port"
printf "New listenPort [%s]: " "$current_port"
read -r listen_port
listen_port="${listen_port:-$current_port}"

if [[ -n "$current_curseforge_key" ]]; then
  echo "Current CurseForge API Key is set."
else
  echo "Current CurseForge API Key is not set. CurseForge identifiers will be skipped."
fi
printf "New CurseForge API Key [keep current, '-' disables]: "
read -r curseforge_key
curseforge_key="${curseforge_key:-$current_curseforge_key}"
if [[ "$curseforge_key" == "-" ]]; then
  curseforge_key=""
fi

if ! [[ "$listen_port" =~ ^[0-9]+$ ]] || (( listen_port < 1 || listen_port > 65535 )); then
  echo "Invalid port: $listen_port" >&2
  exit 1
fi

tmp_config="$(mktemp)"
replace_json_string "$LOCAL_CONFIG" "modsDir" "$mods_dir" > "$tmp_config"
mv "$tmp_config" "$LOCAL_CONFIG"

tmp_config="$(mktemp)"
replace_json_string "$LOCAL_CONFIG" "listenHost" "$listen_host" > "$tmp_config"
mv "$tmp_config" "$LOCAL_CONFIG"

tmp_config="$(mktemp)"
replace_json_number "$LOCAL_CONFIG" "listenPort" "$listen_port" > "$tmp_config"
mv "$tmp_config" "$LOCAL_CONFIG"

tmp_config="$(mktemp)"
replace_json_string "$LOCAL_CONFIG" "curseForgeApiKey" "$curseforge_key" > "$tmp_config"
mv "$tmp_config" "$LOCAL_CONFIG"

cat > "$START_SCRIPT" <<'SH'
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_BIN="$ROOT_DIR/minecraft-mod-sync-server-linux-x64"
CONFIG_FILE="$ROOT_DIR/config/server.local.json"

if [[ ! -x "$SERVER_BIN" ]]; then
  chmod +x "$SERVER_BIN"
fi

exec "$SERVER_BIN" --config "$CONFIG_FILE"
SH

chmod +x "$START_SCRIPT"
chmod +x "$SERVER_BIN" 2>/dev/null || true

echo ""
echo "Updated: $LOCAL_CONFIG"
echo "Generated: $START_SCRIPT"
echo "Remember to run ./linux-set-token.sh before first production use."
echo ""
echo "Run the server with:"
echo "  ./start-server.sh"
