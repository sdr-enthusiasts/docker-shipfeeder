#!/usr/bin/env bash
# shellcheck disable=SC2034,SC2016
set -eo pipefail

if [[ -z "${FEEDER_TEST_CLEAN:-}" ]]; then
    exec env -i PATH="$PATH" FEEDER_TEST_CLEAN=1 bash "$0"
fi

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
eval "$(sed -n '/^connection_metadata() {/,/^check_feed_target() {/p' "$script" | sed '$d')"
eval "$(sed -n '/^add_udp_feed() {/,/^if \[\[ -z "\$SDR_TYPE" \]\]; then/p' "$script" | sed '$d')"
check_feed_target() { return 0; }
chk_enabled() { [[ "${1,,}" == true || "$1" == 1 || "${1,,}" == on ]]; }
s6wrap=()
output_filter_fields='"unique":true'
udp_outputs=() tcp_outputs=() http_outputs=() mqtt_outputs=()
PELYR_STATION_ID='station"one'
PELYR_FEEDER_KEY='key\two'
AISFRIENDS_UDP_PORT='9988'
UDP_FEEDS='feed.aistrail.com:10110,unknown.example:10111'
TCP_FEEDS=''

loader="$(sed -n '/^# Add a number of well-known feeders:/,/^# Local feeds for sxfeeder/p' "$script" | sed '$d')"
loader="${loader//\/feeders\/\*/$repo_dir\/rootfs\/feeders\/*}"
eval "$loader"

[[ -z "$FEEDER_WEBSITE" && -z "$FEEDER_LINK" && -z "$FEEDER_HOSTS" ]]
[[ ${#http_outputs[@]} -eq 1 && ${#udp_outputs[@]} -eq 3 ]]
jq -e '.url == "https://ingest.pelyr.com/v1/aiscatcher" and .userpwd == "station\"one:key\\two" and .description == "Pelyr (http)" and .link == "https://pelyr.com/" and .unique == true' <<< "${http_outputs[0]}" >/dev/null
jq -e '.host == "ais.aisfriends.com" and .description == "AIS Friends (udp)" and .link == "https://www.aisfriends.com/"' <<< "${udp_outputs[0]}" >/dev/null
jq -e '.host == "feed.aistrail.com" and .description == "AIS Trail (udp)" and .link == "https://aistrail.com/"' <<< "${udp_outputs[1]}" >/dev/null
jq -e '.host == "unknown.example" and .description == "unknown.example (udp)" and .link == "https://unknown.example/"' <<< "${udp_outputs[2]}" >/dev/null
jq -e '.description == "Pelyr (http)" and .link == "https://pelyr.com/"' <<< "{$(connection_metadata http 'https://ingest.pelyr.com/feed')}" >/dev/null
jq -e '.description == "Custom (udp)" and .link == "https://custom.example/"' <<< "{$(connection_metadata udp 'feed.aistrail.com:10110' 'Custom' 'https://custom.example/')}" >/dev/null

printf 'Feeder loading tests passed\n'