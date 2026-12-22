#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2154,SC2016,SC2034
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
connector="$repo_dir/rootfs/feeders/gangway.feeder"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
check_feed_target() { return 0; }
chk_enabled() { [[ "${1,,}" == true || "$1" == 1 || "${1,,}" == on ]]; }
connection_metadata() { printf '"description":"%s (%s)","link":"%s"' "${3:-$FEEDER_WEBSITE}" "$1" "${4:-$FEEDER_LINK}"; }
eval "$(sed -n '/^configure_feeder_host() {/,/^if \[\[ -z "\$SDR_TYPE" \]\]; then/p' "$script" | sed '$d')"
eval "$(sed -n '/^add_http_feed() {/,/^add_mqtt_feed() {/p' "$script" | sed '$d')"
output_filter_fields='"unique":true'
udp_outputs=()
tcp_outputs=()
http_outputs=()
GANGWAY_FEEDER_KEY=''
GANGWAY_UDP_PORT=''
GANGWAY_SHAREDATA=''
source "$connector"
[[ ${#http_outputs[@]} -eq 0 && ${#udp_outputs[@]} -eq 0 ]]

GANGWAY_FEEDER_KEY='key"with\slashes'
GANGWAY_UDP_PORT='12345'
source "$connector"
[[ ${#http_outputs[@]} -eq 1 && ${#udp_outputs[@]} -eq 0 ]]
jq -e '
    .url == "https://ais.gangway.app/api/ingest?key=key\"with\\slashes" and
    .interval == 30 and .gzip == true and .response == false and
    .description == "Gangway AIS (http)" and .unique == true
' <<< "${http_outputs[0]}" >/dev/null

http_outputs=()
udp_outputs=()
GANGWAY_FEEDER_KEY=''
source "$connector"
[[ ${#http_outputs[@]} -eq 0 && ${#udp_outputs[@]} -eq 1 ]]
jq -e '.host == "ais.gangway.app" and .port == 12345 and .description == "Gangway AIS (udp)"' <<< "${udp_outputs[0]}" >/dev/null

udp_outputs=()
GANGWAY_UDP_PORT=''
GANGWAY_SHAREDATA=true
source "$connector"
[[ ${#udp_outputs[@]} -eq 1 ]]
jq -e '.host == "gangwayais.com" and .port == 10110 and .description == "Gangway AIS (udp)"' <<< "${udp_outputs[0]}" >/dev/null

printf 'Gangway feeder tests passed\n'
