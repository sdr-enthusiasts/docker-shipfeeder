#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2154,SC2034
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
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
connector="$repo_dir/rootfs/feeders/ulsterradar.feeder"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
check_feed_target() { return 0; }
connection_metadata() { printf '"description":"%s (http)","link":"%s"' "${3:-$FEEDER_WEBSITE}" "${4:-$FEEDER_LINK}"; }
eval "$(sed -n '/^add_http_feed() {/,/^add_mqtt_feed() {/p' "$script" | sed '$d')"
output_filter_fields='"unique":true'
http_outputs=()
ULSTERRADAR_STATION_ID=''
ULSTERRADAR_FEEDER_KEY=''
source "$connector"
[[ ${#http_outputs[@]} -eq 0 ]]

ULSTERRADAR_STATION_ID='station "one'
ULSTERRADAR_FEEDER_KEY='key\with"slashes'
source "$connector"
[[ ${#http_outputs[@]} -eq 1 ]]
jq -e '
    .url == "https://ulsterradar.com/api/ais_ingest.php" and
    .userpwd == "station \"one:key\\with\"slashes" and
    .interval == 30 and
    .gzip == true and
    .response == false and
    .description == "UlsterRadar (http)" and
    .link == "https://ulsterradar.com/" and
    .unique == true
' <<< "${http_outputs[0]}" >/dev/null

http_outputs=()
ULSTERRADAR_STATION_ID='station-only'
ULSTERRADAR_FEEDER_KEY=''
source "$connector"
[[ ${#http_outputs[@]} -eq 0 ]]

printf 'UlsterRadar feeder tests passed\n'
