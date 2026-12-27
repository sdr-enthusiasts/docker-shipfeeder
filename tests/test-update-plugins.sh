#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2016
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
tmp="$(mktemp -d /tmp/test-update-plugins.XXXXXX)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/data/plugins" "$tmp/work" "$tmp/fixtures"
: > "$tmp/curl.log"
: > "$tmp/pkill.log"

fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
assert_content() { [[ "$(<"$1")" == "$2" ]] || fail "unexpected content in $1"; }
assert_count() { [[ "$(wc -l < "$1")" -eq "$2" ]] || fail "unexpected call count in $1"; }

printf '%s\n' 'chk_enabled() { [[ "${1,,}" == true ]]; }' > "$tmp/common"
sed -e "s#/scripts/common#$tmp/common#g" \
    -e "s#/data#$tmp/data#g" \
    -e "s#/tmp/aiscatcher-plugins\.#$tmp/work/aiscatcher-plugins.#g" \
    "$repo_dir/rootfs/scripts/update-plugins" > "$tmp/update-plugins"
if grep -Eq '(^|[[:space:]"=])/data([/[:space:]";]|$)|/scripts/common|/tmp/aiscatcher-plugins\.' "$tmp/update-plugins"; then
  fail 'updater still contains an unredirected runtime path'
fi

printf '%s\n' '#!/usr/bin/env bash' \
  'while (($#)); do' \
  '  if [[ "$1" == --args ]]; then shift; exec "$@"; fi' \
  '  shift' \
  'done' \
  'exit 1' > "$tmp/bin/s6wrap"
printf '%s\n' '#!/usr/bin/env bash' \
  'printf "call\n" >> "$PKILL_LOG"' \
  '[[ "$#" -eq 1 && "$1" == AIS-catcher ]]' > "$tmp/bin/pkill"
printf '%s\n' '#!/usr/bin/env bash' \
  'printf "call\n" >> "$CURL_LOG"' \
  'output=' \
  'url=' \
  'while (($#)); do' \
  '  case "$1" in' \
  '    -o) (($# >= 2)) || exit 2; output="$2"; shift 2 ;;' \
  '    https://*) url="$1"; shift ;;' \
  '    *) shift ;;' \
  '  esac' \
  'done' \
  '[[ "$url" == https://github.com/jvde-github/AIS-catcher/archive/HEAD.tar.gz && "$output" == "$WORK_DIR"/aiscatcher-plugins.*/archive.tar.gz ]] || exit 2' \
  '[[ "${CURL_FAIL:-false}" != true ]] || exit 22' \
  'cp "$ARCHIVE" "$output"' > "$tmp/bin/curl"
chmod +x "$tmp/bin/s6wrap" "$tmp/bin/pkill" "$tmp/bin/curl"

make_archive() {
  local commit="$1" content="$2" archive="$3"
  local root="AIS-catcher-$commit"
  mkdir -p "$tmp/fixtures/$root/plugins"
  printf '%s\n' "$content" > "$tmp/fixtures/$root/plugins/example.pjs"
  printf '%s\n' 'upstream custom' > "$tmp/fixtures/$root/plugins/custom.pjs"
  touch -t 202001010000 "$tmp/fixtures/$root/plugins/"*.pjs
  tar -czf "$archive" -C "$tmp/fixtures" "$root"
}

run_update() {
  local expected_status="$1" enabled="$2" archive="$3" curl_fail="${4:-false}"
  local status=0
  env -i PATH="$tmp/bin:/usr/bin:/bin" HOME="$tmp" \
    UPDATE_PLUGINS="$enabled" REFRESHRATE='' BACKUP_RETENTION_TIME=9999 \
    CURL_LOG="$tmp/curl.log" PKILL_LOG="$tmp/pkill.log" WORK_DIR="$tmp/work" \
    ARCHIVE="$archive" CURL_FAIL="$curl_fail" \
    bash "$tmp/update-plugins" > "$tmp/output" 2>&1 || status=$?
  if [[ "$status" -ne "$expected_status" ]]; then
    cat "$tmp/output" >&2
    fail "expected exit $expected_status, got $status"
  fi
  if compgen -G "$tmp/work/aiscatcher-plugins.*" > /dev/null; then
    fail 'updater left a temporary directory behind'
  fi
}

first_commit=1111111111111111111111111111111111111111
second_commit=2222222222222222222222222222222222222222
third_commit=3333333333333333333333333333333333333333
make_archive "$first_commit" 'first version' "$tmp/first.tar.gz"
make_archive "$second_commit" 'second version' "$tmp/second.tar.gz"
printf '%s\n' 'local customization' > "$tmp/data/plugins/custom.pjs"

run_update 0 false "$tmp/first.tar.gz"
assert_count "$tmp/curl.log" 0
assert_count "$tmp/pkill.log" 0
assert_content "$tmp/data/plugins/custom.pjs" 'local customization'
[[ ! -e "$tmp/data/plugins/.last_commit" ]] || fail 'disabled update wrote a marker'

run_update 0 true "$tmp/first.tar.gz"
assert_count "$tmp/curl.log" 1
assert_count "$tmp/pkill.log" 1
assert_content "$tmp/data/plugins/example.pjs" 'first version'
assert_content "$tmp/data/plugins/custom.pjs" 'local customization'
assert_content "$tmp/data/plugins/.last_commit" '1111111'

run_update 0 true "$tmp/first.tar.gz"
assert_count "$tmp/curl.log" 2
assert_count "$tmp/pkill.log" 1
assert_content "$tmp/data/plugins/example.pjs" 'first version'
assert_content "$tmp/data/plugins/.last_commit" '1111111'

touch -t 203501010000 "$tmp/data/plugins/example.pjs" "$tmp/data/plugins/custom.pjs"
printf '%s\n' 'earlier backup' > "$tmp/data/plugins/example.pjs.~1~"
run_update 0 true "$tmp/second.tar.gz"
assert_count "$tmp/curl.log" 3
assert_count "$tmp/pkill.log" 2
assert_content "$tmp/data/plugins/example.pjs" 'second version'
assert_content "$tmp/data/plugins/example.pjs.~1~" 'earlier backup'
assert_content "$tmp/data/plugins/example.pjs.~2~" 'first version'
assert_content "$tmp/data/plugins/custom.pjs" 'upstream custom'
assert_content "$tmp/data/plugins/custom.pjs.~1~" 'local customization'
assert_content "$tmp/data/plugins/.last_commit" '2222222'
cp -a "$tmp/data/plugins" "$tmp/expected-plugins"

run_update 0 true "$tmp/first.tar.gz" true
assert_count "$tmp/curl.log" 4
assert_count "$tmp/pkill.log" 2
diff -r "$tmp/expected-plugins" "$tmp/data/plugins" || fail 'download failure changed plugin files'
assert_content "$tmp/data/plugins/example.pjs" 'second version'
assert_content "$tmp/data/plugins/.last_commit" '2222222'

printf '%s\n' 'not a tar archive' > "$tmp/invalid.tar.gz"
run_update 1 true "$tmp/invalid.tar.gz"
assert_count "$tmp/curl.log" 5
assert_count "$tmp/pkill.log" 2
diff -r "$tmp/expected-plugins" "$tmp/data/plugins" || fail 'invalid archive changed plugin files'
assert_content "$tmp/data/plugins/example.pjs" 'second version'
assert_content "$tmp/data/plugins/.last_commit" '2222222'

mkdir -p "$tmp/fixtures/AIS-catcher-$third_commit/other"
printf '%s\n' 'not a plugin' > "$tmp/fixtures/AIS-catcher-$third_commit/other/file"
tar -czf "$tmp/missing-plugins.tar.gz" -C "$tmp/fixtures" "AIS-catcher-$third_commit"
run_update 1 true "$tmp/missing-plugins.tar.gz"
assert_count "$tmp/curl.log" 6
assert_count "$tmp/pkill.log" 2
diff -r "$tmp/expected-plugins" "$tmp/data/plugins" || fail 'extraction failure changed plugin files'
assert_content "$tmp/data/plugins/example.pjs" 'second version'
assert_content "$tmp/data/plugins/custom.pjs" 'upstream custom'
assert_content "$tmp/data/plugins/example.pjs.~1~" 'earlier backup'
assert_content "$tmp/data/plugins/example.pjs.~2~" 'first version'
assert_content "$tmp/data/plugins/.last_commit" '2222222'

printf 'Plugin updater tests passed\n'
