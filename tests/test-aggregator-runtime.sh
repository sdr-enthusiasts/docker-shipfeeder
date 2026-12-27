#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2154,SC2016,SC2030,SC2031,SC2034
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

if [[ -z "${FEEDER_TEST_CLEAN:-}" ]]; then
    exec env -i PATH="$PATH" FEEDER_TEST_CLEAN=1 bash "$0"
fi

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT
export AGGREGATOR_STATE_FILE="$temp_dir/aggregators.json"
source "$repo_dir/rootfs/scripts/aggregator-state"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
eval "$(sed -n '/^connection_metadata() {/,/^check_feed_target() {/p' "$script" | sed '$d')"
eval "$(sed -n '/^configure_feeder_host() {/,/^if \[\[ -z "\$SDR_TYPE" \]\]; then/p' "$script" | sed '$d')"
check_feed_target() { return 0; }
chk_enabled() { [[ "${1,,}" == true || "$1" == 1 || "${1,,}" == on ]]; }
s6wrap=()
output_filter_fields='"unique":true'
udp_outputs=() tcp_outputs=() http_outputs=() mqtt_outputs=()
loader="$(sed -n '/^# Add a number of well-known feeders:/,/^# Local feeds for sxfeeder/p' "$script" | sed '$d')"
loader="${loader//\/feeders\/\*/$repo_dir\/rootfs\/feeders\/*}"

payload='$(touch '"$temp_dir"'/injected); `touch '"$temp_dir"'/injected` "quoted"'$'\t\001'
jq -n --arg payload "$payload" '{feeders:{
    pelyr:{enabled:true,values:{PELYR_STATION_ID:"web-station",PELYR_FEEDER_KEY:$payload,PATH:"/evil"}},
    aishub:{enabled:false,values:{AISHUB_UDP_PORT:"1234"}},
    boatbeacon:{enabled:true,values:{}},
    aiscatcher:{enabled:false,values:{}}
}}' > "$AGGREGATOR_STATE_FILE"
PELYR_STATION_ID='environment-station'
AISHUB_UDP_PORT='9000'
AISHUB_UDP_HOST='custom.aishub.test'
BOATBEACON_SHAREDATA=false
AISCATCHER_FEEDER_KEY=environment-key
UDP_FEEDS='custom.aishub.test:1234'
TCP_FEEDS=''
eval "$loader"
[[ ! -e "$temp_dir/injected" && "$PATH" != /evil ]]
[[ "$PELYR_STATION_ID" == environment-station && "$AISHUB_UDP_PORT" == 9000 && "$BOATBEACON_SHAREDATA" == false ]]
[[ -z "$sharing_json" ]]
printf '%s\n' "${http_outputs[@]}" | jq -s -e --arg payload "$payload" 'any(.[]; .userpwd == ("environment-station:" + $payload))' >/dev/null
printf '%s\n' "${udp_outputs[@]}" | jq -s -e '
    any(.[]; .host == "boatbeaconapp.com" and .port == 5322) and
    any(.[]; .host == "custom.aishub.test" and .port == 1234 and .description == "AISHub (udp)") and
    ([.[] | select(.description == "AISHub (udp)")] | length == 1)' >/dev/null

(
    export AGGREGATOR_STATE_FILE="$temp_dir/vesseltracker.json"
    jq -n '{feeders:{vesseltracker:{enabled:true,values:{VESSELTRACKER_UDP_HOST:"legacy.example:9876",VESSELTRACKER_UDP_PORT:"1234"}}}}' > "$AGGREGATOR_STATE_FILE"
    unset VESSELTRACKER_UDP_HOST VESSELTRACKER_UDP_PORT VESSELTRACKER_TCP_HOST VESSELTRACKER_TCP_PORT
    aggregator_apply_state "$repo_dir/rootfs/feeders/vesseltracker.feeder"
    [[ -z "${VESSELTRACKER_UDP_HOST:-}" && "$VESSELTRACKER_UDP_PORT" == 1234 ]]
    udp_outputs=()
    source "$repo_dir/rootfs/feeders/vesseltracker.feeder"
    printf '%s\n' "${udp_outputs[@]}" | jq -s -e 'any(.[]; .host == "aisstaging.vesseltracker.com" and .port == 1234)' >/dev/null

    VESSELTRACKER_UDP_HOST='override.example' VESSELTRACKER_UDP_PORT=''
    aggregator_apply_state "$repo_dir/rootfs/feeders/vesseltracker.feeder"
    [[ "$VESSELTRACKER_UDP_HOST" == override.example && "$VESSELTRACKER_UDP_PORT" == 1234 ]]
    udp_outputs=()
    source "$repo_dir/rootfs/feeders/vesseltracker.feeder"
    printf '%s\n' "${udp_outputs[@]}" | jq -s -e 'any(.[]; .host == "override.example" and .port == 1234)' >/dev/null

    VESSELTRACKER_UDP_HOST='override.example:4567' VESSELTRACKER_UDP_PORT=''
    aggregator_apply_state "$repo_dir/rootfs/feeders/vesseltracker.feeder"
    [[ "$VESSELTRACKER_UDP_HOST" == override.example:4567 && -z "$VESSELTRACKER_UDP_PORT" ]]
    udp_outputs=()
    source "$repo_dir/rootfs/feeders/vesseltracker.feeder"
    printf '%s\n' "${udp_outputs[@]}" | jq -s -e 'any(.[]; .host == "override.example" and .port == 4567)' >/dev/null
)

(
    export AGGREGATOR_STATE_FILE="$temp_dir/precedence.json"
    jq -n '{feeders:{
        pelyr:{enabled:true,values:{PELYR_STATION_ID:"web-station",PELYR_FEEDER_KEY:"web-key"}},
        gangway:{enabled:true,values:{GANGWAY_FEEDER_KEY:"web-key"}},
        shipfinder:{enabled:true,values:{SHIPFINDER_UDP_PORT:"5555"}},
        shipxplorer:{enabled:true,values:{SHIPXPLORER_SHARING_KEY:"web-key",SHIPXPLORER_SERIAL_NUMBER:"web-serial"}}
    }}' > "$AGGREGATOR_STATE_FILE"
    unset PELYR_STATION_ID PELYR_FEEDER_KEY
    PELYR_UDP_PORT=1234 SHIPFINDER_TCP_PORT=5678 SHIPXPLORER_UDP_PORT=6789
    udp_outputs=() tcp_outputs=() http_outputs=() mqtt_outputs=()
    eval "$loader"
    printf '%s\n' "${http_outputs[@]}" | jq -s -e '[.[] | select(.description == "Pelyr" or .description == "Gangway AIS")] | length == 0' >/dev/null
    printf '%s\n' "${udp_outputs[@]}" | jq -s -e '
        any(.[]; .host == "udp.pelyr.com" and .port == 1234) and
        any(.[]; .host == "gangwayais.com" and .port == 10110) and
        any(.[]; .host == "hub.shipxplorer.com" and .port == 6789) and
        ([.[] | select(.host == "ais.shipfinder.co.uk")] | length == 0)' >/dev/null
    printf '%s\n' "${tcp_outputs[@]}" | jq -s -e '[.[] | select(.host == "ais.shipfinder.co.uk" and .port == 5678)] | length == 1' >/dev/null
    aggregator_apply_state "$repo_dir/rootfs/feeders/shipxplorer.feeder"
    [[ -z "${SHIPXPLORER_SHARING_KEY:-}${SHIPXPLORER_SERIAL_NUMBER:-}" && "$aggregator_disabled" == false ]]
)

(
    export AGGREGATOR_STATE_FILE="$temp_dir/conditions.json"
    jq -n '{feeders:{
        pelyr:{enabled:true,values:{PELYR_STATION_ID:"web-station",PELYR_FEEDER_KEY:"web-key"}},
        gangway:{enabled:true,values:{GANGWAY_FEEDER_KEY:"web-key"}},
        shipfinder:{enabled:true,values:{SHIPFINDER_TCP_PORT:"5678",SHIPFINDER_SHAREDATA:"true"}},
        boatbeacon:{enabled:true,values:{}}
    }}' > "$AGGREGATOR_STATE_FILE"
    unset PELYR_STATION_ID PELYR_FEEDER_KEY PELYR_UDP_PORT GANGWAY_FEEDER_KEY SHIPFINDER_SHAREDATA SHIPFINDER_TCP_PORT
    PELYR_UDP_HOST='override.test:4321'
    aggregator_apply_state "$repo_dir/rootfs/feeders/pelyr.feeder"
    [[ -z "${PELYR_STATION_ID:-}${PELYR_FEEDER_KEY:-}" && "$aggregator_disabled" == false ]]
    PELYR_UDP_HOST='override.test:' PELYR_STATION_ID='env-station'
    aggregator_apply_state "$repo_dir/rootfs/feeders/pelyr.feeder"
    [[ "$PELYR_STATION_ID" == env-station && "$PELYR_FEEDER_KEY" == web-key ]]
    GANGWAY_UDP_PORT=1234
    aggregator_apply_state "$repo_dir/rootfs/feeders/gangway.feeder"
    [[ "$GANGWAY_FEEDER_KEY" == web-key && "$GANGWAY_UDP_PORT" == 1234 ]]
    unset GANGWAY_FEEDER_KEY
    unset GANGWAY_UDP_PORT
    aggregator_apply_state "$repo_dir/rootfs/feeders/gangway.feeder"
    [[ -z "${GANGWAY_FEEDER_KEY:-}${GANGWAY_UDP_PORT:-}" ]]
    aggregator_apply_state "$repo_dir/rootfs/feeders/shipfinder.feeder"
    [[ "$SHIPFINDER_TCP_PORT" == 5678 && -z "${SHIPFINDER_SHAREDATA:-}" ]]
    BOATBEACON_SHAREDATA=false
    aggregator_apply_state "$repo_dir/rootfs/feeders/boatbeacon.feeder"
    [[ "$BOATBEACON_SHAREDATA" == true ]]
)

mkdir -p "$temp_dir/scripts" "$temp_dir/bin" "$temp_dir/run" "$temp_dir/log" "$temp_dir/feeders"
cp "$repo_dir/rootfs/scripts/aggregator-state" "$temp_dir/scripts/aggregator-state"
cp "$repo_dir/rootfs/feeders/shipxplorer.feeder" "$temp_dir/feeders/shipxplorer.feeder"
printf '%s\n' 'chk_enabled() { [[ "${1,,}" == true || "$1" == 1 || "${1,,}" == on ]]; }' > "$temp_dir/scripts/common"
sed -e "s|/etc/sxfeeder.ini|$temp_dir/sxfeeder.ini|g" \
    -e "s|/var/run/sxfeeder|$temp_dir/run/sxfeeder|g" \
    -e "s|/var/log/sxfeeder.log|$temp_dir/log/sxfeeder.log|g" \
    -e "s|/proc_cpuinfo|$temp_dir/proc_cpuinfo|g" \
    "$repo_dir/rootfs/scripts/sxfeeder-config" > "$temp_dir/scripts/sxfeeder-config"
for service in 40-sxfeeder sxfeeder; do
    sed -e "s|/scripts/|$temp_dir/scripts/|g" \
        -e "s|/feeders/|$temp_dir/feeders/|g" \
        -e "s|/usr/local/bin/AIS-catcher|$temp_dir/bin/AIS-catcher|g" \
        -e "s|/usr/bin/sxfeeder|$temp_dir/bin/sxfeeder|g" \
        "$repo_dir/rootfs/etc/s6-overlay/scripts/$service" > "$temp_dir/$service"
done
printf '%s\n' '#!/bin/bash' 'while [[ "$1" != --args ]]; do shift; done' 'shift' 'exec "$@"' > "$temp_dir/bin/s6wrap"
printf '%s\n' '#!/bin/bash' 'exit 0' > "$temp_dir/bin/AIS-catcher"
printf '%s\n' '#!/bin/bash' 'exit 0' > "$temp_dir/bin/pgrep"
printf '%s\n' '#!/bin/bash' '[[ "$1" == infinity ]] && printf "sleep\n" >> "$TEST_LOG"' 'exit 0' > "$temp_dir/bin/sleep"
printf '%s\n' '#!/bin/bash' '[[ "$1" == --help ]] && exit 0' 'printf "started\n" >> "$TEST_LOG"' > "$temp_dir/bin/sxfeeder"
chmod +x "$temp_dir/bin/"*
export PATH="$temp_dir/bin:$PATH" TEST_LOG="$temp_dir/service.log"

jq -n --arg key "$payload" '{feeders:{shipxplorer:{enabled:true,values:{SHIPXPLORER_SHARING_KEY:$key,SHIPXPLORER_SERIAL_NUMBER:"web-serial"}}}}' > "$AGGREGATOR_STATE_FILE"
bash "$temp_dir/40-sxfeeder"
grep -Fx "key=$payload" "$temp_dir/sxfeeder.ini" >/dev/null
grep -Fx 'sn=web-serial' "$temp_dir/sxfeeder.ini" >/dev/null
rm "$temp_dir/sxfeeder.ini"
bash "$temp_dir/sxfeeder"
grep -Fx "key=$payload" "$temp_dir/sxfeeder.ini" >/dev/null
grep -Fx started "$TEST_LOG" >/dev/null
[[ ! -e "$temp_dir/injected" ]]

SHARING_KEY=environment-key SERIAL_NUMBER=environment-serial bash "$temp_dir/sxfeeder"
grep -Fx 'key=environment-key' "$temp_dir/sxfeeder.ini" >/dev/null
grep -Fx 'sn=environment-serial' "$temp_dir/sxfeeder.ini" >/dev/null
SX_SHARING_KEY=legacy-key SX_SERIAL_NUMBER=legacy-serial bash "$temp_dir/sxfeeder"
grep -Fx 'key=legacy-key' "$temp_dir/sxfeeder.ini" >/dev/null
grep -Fx 'sn=legacy-serial' "$temp_dir/sxfeeder.ini" >/dev/null
rm "$temp_dir/sxfeeder.ini" "$TEST_LOG"
SHIPXPLORER_UDP_PORT=1234 bash "$temp_dir/sxfeeder"
grep -Fx sleep "$TEST_LOG" >/dev/null
if grep -q started "$TEST_LOG"; then exit 1; fi
[[ ! -e "$temp_dir/sxfeeder.ini" ]]
SX_SHARING_KEY=partial-key bash "$temp_dir/40-sxfeeder"
grep -Fx 'key=partial-key' "$temp_dir/sxfeeder.ini" >/dev/null
grep -Fx 'sn=web-serial' "$temp_dir/sxfeeder.ini" >/dev/null
jq '.feeders.shipxplorer.values.SHARING_KEY = "web-priority" | .feeders.shipxplorer.values.SERIAL_NUMBER = "web-priority-serial"' "$AGGREGATOR_STATE_FILE" > "$temp_dir/state.tmp"
mv "$temp_dir/state.tmp" "$AGGREGATOR_STATE_FILE"
bash "$temp_dir/sxfeeder"
grep -Fx 'key=web-priority' "$temp_dir/sxfeeder.ini" >/dev/null
grep -Fx 'sn=web-priority-serial' "$temp_dir/sxfeeder.ini" >/dev/null
jq '.feeders.shipxplorer.enabled = false' "$AGGREGATOR_STATE_FILE" > "$temp_dir/state.tmp"
mv "$temp_dir/state.tmp" "$AGGREGATOR_STATE_FILE"
rm "$TEST_LOG"
SHARING_KEY=environment-key SERIAL_NUMBER=environment-serial bash "$temp_dir/sxfeeder"
grep -Fx sleep "$TEST_LOG" >/dev/null
if grep -q started "$TEST_LOG"; then exit 1; fi
rm "$temp_dir/sxfeeder.ini"
SHARING_KEY=environment-key SERIAL_NUMBER=environment-serial bash "$temp_dir/40-sxfeeder"
[[ ! -e "$temp_dir/sxfeeder.ini" ]]
jq '.feeders.shipxplorer.enabled = true | .feeders.shipxplorer.values.SHARING_KEY = "bad\nkey"' "$AGGREGATOR_STATE_FILE" > "$temp_dir/state.tmp"
mv "$temp_dir/state.tmp" "$AGGREGATOR_STATE_FILE"
rm "$TEST_LOG"
bash "$temp_dir/sxfeeder"
grep -Fx sleep "$TEST_LOG" >/dev/null
[[ ! -e "$temp_dir/sxfeeder.ini" ]]
printf 'Aggregator runtime tests passed\n'
