#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="$ROOT_DIR/config"
EXAMPLE_CONFIG="$CONFIG_DIR/server.example.json"
LOCAL_CONFIG="$CONFIG_DIR/server.local.json"

read_json_string() {
  local file="$1"
  local key="$2"
  local fallback="$3"
  local value
  value="$(sed -nE "s/^[[:space:]]*\"$key\"[[:space:]]*:[[:space:]]*\"([^\"]*)\".*$/\\1/p" "$file" | head -n 1)"
  printf '%s\n' "${value:-$fallback}"
}

json_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  printf '%s' "$value"
}

replace_json_string() {
  local file="$1"
  local key="$2"
  local value
  value="$(json_escape "$3")"
  sed -E "s|^([[:space:]]*\"$key\"[[:space:]]*:[[:space:]]*)\"[^\"]*\"(.*)$|\\1\"$value\"\\2|" "$file"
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

current_token="$(read_json_string "$LOCAL_CONFIG" "sharedToken" "")"

echo "Minecraft Mod Sync sharedToken setup"
echo ""
if [[ -n "$current_token" && "$current_token" != "replace-with-a-private-token" ]]; then
  echo "Current sharedToken is set."
else
  echo "Current sharedToken is not set or still uses the example value."
fi

while true; do
  printf "New sharedToken: "
  read -r new_token
  if [[ -n "$new_token" && "$new_token" != "replace-with-a-private-token" && "$new_token" != "change-me" ]]; then
    break
  fi
  echo "sharedToken cannot be empty or use an example value."
done

tmp_config="$(mktemp)"
replace_json_string "$LOCAL_CONFIG" "sharedToken" "$new_token" > "$tmp_config"
mv "$tmp_config" "$LOCAL_CONFIG"

echo ""
echo "Updated sharedToken in: $LOCAL_CONFIG"
echo "Restart the server for the new token to take effect."
