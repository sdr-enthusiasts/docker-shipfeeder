#!/usr/bin/env bash
# shellcheck disable=SC2034
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$repo_dir/rootfs/etc/s6-overlay/scripts/aiscatcher"
eval "$(sed -n '/^json_esc() {/,/^jstr() {/p' "$script")"
check_feed_target() { return 0; }
connection_metadata() { printf '"description":"AISSeaStats (http)","link":"%s"' "$4"; }
eval "$(sed -n '/^add_http_feed() {/,/^add_mqtt_feed() {/p' "$script" | sed '$d')"
# shellcheck disable=SC2016
connector="$(sed -n '/^if \[\[ -n "\$AISSEASTATS_FEEDER_KEY" \]\]; then/,/^fi/p' "$script")"
output_filter_fields='"unique":true'
http_outputs=()
AISSEASTATS_FEEDER_KEY=''
STATION_NAME='Station "One"'
eval "$connector"
[[ ${#http_outputs[@]} -eq 0 ]]

AISSEASTATS_FEEDER_KEY='key"with\slashes'
AISSEASTATS_URL=''
eval "$connector"
[[ ${#http_outputs[@]} -eq 1 ]]
jq -e '.url == "http://ais-app-1/ingest.php" and .interval == 15 and .gzip == true and .response == false and .userpwd == "aisseastats:key\"with\\slashes" and .id == "Station \"One\"" and .description == "AISSeaStats (http)" and .link == "https://github.com/Crchlnn/AISSeaStats/" and .unique == true' <<< "${http_outputs[0]}" >/dev/null

for AISSEASTATS_URL in 'http://example.test:8095' 'http://example.test:8095/' 'http://example.test:8095/ingest.php'; do
	http_outputs=()
	eval "$connector"
	jq -e '.url == "http://example.test:8095/ingest.php" and .link == "https://github.com/Crchlnn/AISSeaStats/"' <<< "${http_outputs[0]}" >/dev/null
done

printf 'AISSeaStats feed tests passed\n'
