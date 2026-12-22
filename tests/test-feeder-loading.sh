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

if [[ -z "${FEEDER_TEST_CLEAN:-}" ]]; then
    exec env -i PATH="$PATH" FEEDER_TEST_CLEAN=1 bash "$0"
fi

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
source "$repo_dir/rootfs/scripts/aggregator-state"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
eval "$(sed -n '/^connection_metadata() {/,/^check_feed_target() {/p' "$script" | sed '$d')"
eval "$(sed -n '/^configure_feeder_host() {/,/^if \[\[ -z "\$SDR_TYPE" \]\]; then/p' "$script" | sed '$d')"
check_feed_target() { return 0; }
chk_enabled() { [[ "${1,,}" == true || "$1" == 1 || "${1,,}" == on ]]; }
s6wrap=()
output_filter_fields='"unique":true'
udp_outputs=() tcp_outputs=() http_outputs=() mqtt_outputs=()
PELYR_STATION_ID='station"one'
PELYR_FEEDER_KEY='key\two'
AISHUB_UDP_HOST='aishub.example:12345'
AISHUB_TCP_HOST='aishub-tcp.example:23456'
AISFRIENDS_UDP_PORT='9988'
AISTRAIL_FEEDER_KEY='trail-key'
MARINETRAFFIC_UDP_PORT='1234'
SHIPFINDER_TCP_PORT='7654'
BOATBEACON_TCP_PORT='7655'
VESSELFINDER_TCP_PORT='7656'
SHIPPINGEXPLORER_TCP_PORT='7657'
RADARVIRTUEL_FEEDER_KEY='radar"key\one'
RADARVIRTUEL_STATION_ID='radar-station'
ADSBITALIA_STATION_ID='italy-station'
SKYDEX_FEEDER_KEY='test-key'
AIRFRAMES_STATION_ID='airframes-station'
VESSELTRACKER_UDP_PORT='10110'
AISVESSELTRACKER_UDP_PORT='10111'
UDP_FEEDS='feed.aistrail.com:10110,unknown.example:10111,gangwayais.com:10110'
TCP_FEEDS=''

loader="$(sed -n '/^# Add a number of well-known feeders:/,/^# Local feeds for sxfeeder/p' "$script" | sed '$d')"
loader="${loader//\/feeders\/\*/$repo_dir\/rootfs\/feeders\/*}"
eval "$loader"

[[ -z "$FEEDER_WEBSITE" && -z "$FEEDER_LINK" && -z "${FEEDER_UDP_HOST:-}" && -z "${FEEDER_TCP_HOST:-}" && -z "${FEEDER_HTML_HOST:-}" && -z "$FEEDER_METADATA_HOSTS" && -z "${FEEDER_HTML_URL:-}" ]]
[[ ${#http_outputs[@]} -eq 6 && ${#udp_outputs[@]} -eq 8 && ${#tcp_outputs[@]} -eq 5 ]]
printf '%s\n' "${http_outputs[@]}" | jq -s -e '
    any(.[]; .url == "https://ingest.pelyr.com/v1/aiscatcher" and .userpwd == "station\"one:key\\two" and .description == "Pelyr (http)" and .link == "https://pelyr.com/" and .unique == true) and
    any(.[]; .url == "https://api.aistrail.com/feed" and .userpwd == "station:trail-key" and .description == "AIS Trail (http)") and
    any(.[]; .url == "https://feed.adsbitalia.it/api/ais" and .id == "italy-station" and .link == "https://adsbitalia.it/api/ais?id=italy-station") and
    any(.[]; .url == "http://ais.adsbnetwork.com:3002/ingester/insert/lourd" and .id == "radar-station" and .userpwd == "shipfeeder:radar\"key\\one" and .gzip == true and .interval == 30 and .response == false and .description == "RadarVirtuel (http)") and
    any(.[]; .url == "https://test-key@skydex.online/api/ais/feed" and .link == "https://skydex.online/feed") and
    any(.[]; .url == "http://feed.airframes.io:5599" and .id == "airframes-station" and .protocol == "AIRFRAMES" and .gzip == true)' >/dev/null
printf '%s\n' "${udp_outputs[@]}" | jq -s -e '
    any(.[]; .host == "ais.aisfriends.com" and .description == "AIS Friends (udp)" and .link == "https://www.aisfriends.com/") and
    any(.[]; .host == "5.9.207.224" and .port == 1234 and .description == "MarineTraffic (udp)") and
    any(.[]; .host == "feed.aistrail.com" and .description == "AIS Trail (udp)" and .link == "https://aistrail.com/") and
    any(.[]; .host == "unknown.example" and .description == "unknown.example (udp)" and .link == "https://unknown.example/") and
    any(.[]; .host == "aisstaging.vesseltracker.com" and .port == 10110 and .description == "VesselTracker (udp)") and
    any(.[]; .host == "ais.aisvesseltracker.com" and .port == 10111 and .description == "AisVesselTracker (udp)") and
    any(.[]; .host == "gangwayais.com" and .port == 10110 and .description == "Gangway AIS (udp)") and
    any(.[]; .host == "aishub.example" and .port == 12345 and .description == "AISHub (udp)")' >/dev/null
printf '%s\n' "${tcp_outputs[@]}" | jq -s -e 'any(.[]; .host == "ais.shipfinder.co.uk" and .port == 7654 and .description == "ShipFinder (tcp)") and
    any(.[]; .host == "boatbeaconapp.com" and .port == 7655 and .description == "BoatBeacon (tcp)") and
    any(.[]; .host == "ais.vesselfinder.com" and .port == 7656 and .description == "VesselFinder (tcp)") and
    any(.[]; .host == "144.76.54.111" and .port == 7657 and .description == "ShippingExplorer (tcp)") and
    any(.[]; .host == "aishub-tcp.example" and .port == 23456 and .description == "AISHub (tcp)")' >/dev/null
jq -e '.description == "Pelyr (http)" and .link == "https://pelyr.com/"' <<< "{$(connection_metadata http 'https://ingest.pelyr.com/feed')}" >/dev/null
jq -e '.description == "Custom (udp)" and .link == "https://custom.example/"' <<< "{$(connection_metadata udp 'feed.aistrail.com:10110' 'Custom' 'https://custom.example/')}" >/dev/null

# The RadarVirtuel key is optional and must not change the remaining feed fields.
http_outputs=()
RADARVIRTUEL_FEEDER_KEY=''
source "$repo_dir/rootfs/feeders/radarvirtuel.feeder"
[[ ${#http_outputs[@]} -eq 1 ]]
jq -e '.id == "radar-station" and .gzip == true and .interval == 30 and .response == false and (has("userpwd") | not)' <<< "${http_outputs[0]}" >/dev/null

# A feeder key can enable RadarVirtuel without a station ID.
http_outputs=()
RADARVIRTUEL_FEEDER_KEY='radar"key\one'
RADARVIRTUEL_STATION_ID=''
source "$repo_dir/rootfs/feeders/radarvirtuel.feeder"
[[ ${#http_outputs[@]} -eq 1 ]]
jq -e '.userpwd == "shipfeeder:radar\"key\\one" and (has("id") | not)' <<< "${http_outputs[0]}" >/dev/null

printf 'Feeder loading tests passed\n'
