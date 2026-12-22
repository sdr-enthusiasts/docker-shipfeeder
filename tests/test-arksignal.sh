#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2154,SC2034
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
check_feed_target() { return 0; }
connection_metadata() { printf '"description":"%s (http)","link":"%s"' "${3:-$FEEDER_WEBSITE}" "${4:-$FEEDER_LINK}"; }
eval "$(sed -n '/^add_http_feed() {/,/^add_mqtt_feed() {/p' "$script" | sed '$d')"
connector="$repo_dir/rootfs/feeders/arksignal.feeder"
output_filter_fields='"unique":true'
http_outputs=()
ARKSIGNAL_FEEDER_KEY=''
source "$connector"
[[ ${#http_outputs[@]} -eq 0 ]]

ARKSIGNAL_FEEDER_KEY='key"with\slashes'
source "$connector"
[[ ${#http_outputs[@]} -eq 1 ]]
jq -e '.url == "https://arksignal.net/ais/push/key\"with\\slashes" and .gzip == true and .protocol == "MINIMAL" and .interval == 30 and .response == false and .description == "ArkSignal (http)" and .link == "https://arksignal.net/" and .unique == true' <<< "${http_outputs[0]}" >/dev/null

printf 'ArkSignal feed tests passed\n'
