#!/command/with-contenv bash
# shellcheck shell=bash disable=SC1090,SC1091,SC2154,SC2086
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

echo "Shell: $(bash --version)"

[[ "$1" != "" ]] && BRANCH="$1" || BRANCH="$(git branch --show-current)"
[[ "$BRANCH" == "main" ]] && TAG="latest" || TAG="$BRANCH"
[[ "$ARCHS" == "" ]] && ARCHS="linux/arm64,linux/amd64"

BASETARGET1=ghcr.io/sdr-enthusiasts
BASETARGET2=ghcr.io/sdr-enthusiasts

IMAGE1="$BASETARGET1/shipxplorer:$TAG"
IMAGE2="$BASETARGET2/docker-shipfeeder:$TAG"

echo "press enter to start building $IMAGE1 and $IMAGE2 from $BRANCH"

#shellcheck disable=SC2162
read

starttime="$(date +%s)"
# rebuild the container
set -x

git pull -a
cp -f Dockerfile /tmp
if [[ "$(uname -s)" == "Darwin" ]]
then
    sed -i  '' 's/##BRANCH##/'"$BRANCH"'/g' Dockerfile
else
    sed -i 's/##BRANCH##/'"$BRANCH"'/g' Dockerfile
fi

docker buildx build -f Dockerfile --compress --push $2 --platform $ARCHS --tag $IMAGE1 ${IMAGE2:+--tag $IMAGE2} .
mv -f /tmp/Dockerfile .
echo "Total build time: $(( $(date +%s) - starttime )) seconds"
