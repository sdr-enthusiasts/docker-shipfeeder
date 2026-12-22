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
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
check_feed_target() { return 0; }
connection_metadata() { printf '"description":"%s (http)","link":"%s"' "${3:-$FEEDER_WEBSITE}" "${4:-$FEEDER_LINK}"; }
eval "$(sed -n '/^add_http_feed() {/,/^add_mqtt_feed() {/p' "$script" | sed '$d')"
connector="$repo_dir/rootfs/feeders/aisseastats.feeder"
output_filter_fields='"unique":true'
http_outputs=()
AISSEASTATS_FEEDER_KEY=''
STATION_NAME='Station "One"'
source "$connector"
[[ ${#http_outputs[@]} -eq 0 ]]

AISSEASTATS_FEEDER_KEY='key"with\slashes'
AISSEASTATS_URL=''
source "$connector"
[[ ${#http_outputs[@]} -eq 1 ]]
jq -e '.url == "http://ais-app-1:8080/ingest.php" and .interval == 15 and .gzip == true and .response == false and .userpwd == "aisseastats:key\"with\\slashes" and .id == "Station \"One\"" and .description == "AISSeaStats (http)" and .link == "https://github.com/Crchlnn/AISSeaStats/" and .unique == true' <<< "${http_outputs[0]}" >/dev/null

for AISSEASTATS_URL in 'http://example.test:8095' 'http://example.test:8095/' 'http://example.test:8095/ingest.php'; do
	http_outputs=()
	source "$connector"
	jq -e '.url == "http://example.test:8095/ingest.php" and .link == "https://github.com/Crchlnn/AISSeaStats/"' <<< "${http_outputs[0]}" >/dev/null
done

printf 'AISSeaStats feed tests passed\n'
