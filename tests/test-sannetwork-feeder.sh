#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2154,SC2034,SC2016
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

: "${SANNETWORK_TCP_PORT:?set SANNETWORK_TCP_PORT to run this test}"
expected_port="$SANNETWORK_TCP_PORT"

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
eval "$(sed -n '/^connection_metadata() {/,/^check_feed_target() {/p' "$script" | sed '$d')"
eval "$(sed -n '/^configure_feeder_host() {/,/^if \[\[ -z "\$SDR_TYPE" \]\]; then/p' "$script" | sed '$d')"
check_feed_target() { return 0; }
s6wrap=()
output_filter_fields='"unique":true'
tcp_outputs=()

source "$repo_dir/rootfs/feeders/sannetwork.feeder"

[[ ${#tcp_outputs[@]} -eq 1 ]]
printf '%s\n' "${tcp_outputs[@]}" | jq -e --argjson port "$expected_port" '
    .host == "ingest.sannetwork.net" and
    .port == $port and
    .description == "SanNetwork (tcp)" and
    .link == "https://www.sannetwork.net/" and
    .unique == true
' >/dev/null

printf 'SanNetwork feeder test passed\n'
