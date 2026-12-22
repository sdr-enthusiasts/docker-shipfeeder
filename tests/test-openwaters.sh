#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2154,SC2034,SC2016,SC2317,SC2329
# Copyright (C) 2022-2026, Ramon F. Kolb (kx1t)
#
# This program is free software: you can redistribute it and/or modify it
# under the terms of the GNU General Public License as published by the
# Free Software Foundation, either version 3 of the License, or (at your option)
# any later version.
#
# This program is distributed in the hope that it will be useful, but
# WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
# or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License along with this program.
# If not, see <https://www.gnu.org/licenses/>.
set -eo pipefail

# The Open Waters feeder names the software and image version in the token request and in the MQTT client id.
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
eval "$(sed -n '/^configure_feeder_host() {/,/^# Add a "host:port"/p' "$script" | sed '$d')"
chk_enabled() { [[ "${1,,}" == true ]]; }
s6wrap=()
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
printf '#!/usr/bin/env bash\nprintf "%%s" "$3" > "%s/user-agent"\nprintf "test-token"\n' "$tmp" > "$tmp/get-token"
chmod +x "$tmp/get-token"
feeder="$(sed -e "s#/scripts/openwaters-get-token#$tmp/get-token#g" -e "s#/\.CONTAINER_VERSION#$tmp/version#g" "$repo_dir/rootfs/feeders/openwaters.feeder")"

run_feeder() ( # run_feeder <version file content, or "-" for no file> : prints the MQTT entry
    set +e
    rm -f "$tmp/version" "$tmp/user-agent"
    [[ "$1" != "-" ]] && printf '%s\n' "$1" > "$tmp/version"
    add_mqtt_feed() { printf '{"url":%s,%s}\n' "$(jstr "$1")" "$2"; }
    add_udp_feed() { printf 'unexpected UDP feed %s\n' "$1" >&2; exit 1; }
    OPENWATERS_SHAREDATA=true OPENWATERS_FEEDER_KEY='' OPENWATERS_URL=''
    eval "$feeder"
)
contact='(https://github.com/sdr-enthusiasts/docker-shipfeeder)'

run_feeder '20261212-143000_abc1234_main' | jq -e '
    .url == "wssmqtt://x:test-token@ais.openwaters.io:443/v1/stream" and .msgformat == "NMEA" and
    .client_id == "docker-shipfeeder/20261212-143000_abc1234_main"' >/dev/null
[[ "$(cat "$tmp/user-agent")" == "docker-shipfeeder/20261212-143000_abc1234_main $contact" ]]

# A branch name can hold characters that are not safe in a product token, and can be long:
run_feeder '20261212-143000_abc1234_fix/a "long" branch name that goes on' | jq -e '
    .client_id == "docker-shipfeeder/20261212-143000_abc1234_fix-a--long--bra"' >/dev/null
[[ "$(cat "$tmp/user-agent")" == "docker-shipfeeder/20261212-143000_abc1234_fix-a--long--bra $contact" ]]

# Without a version the feed sets no client id:
run_feeder - | jq -e '.msgformat == "NMEA" and (has("client_id") | not)' >/dev/null
[[ "$(cat "$tmp/user-agent")" == "docker-shipfeeder $contact" ]]

# The token script sends the name it is given as the User-Agent:
grep -q -- '-A "\$USER_AGENT"' "$repo_dir/rootfs/scripts/openwaters-get-token"

printf 'Open Waters tests passed\n'
