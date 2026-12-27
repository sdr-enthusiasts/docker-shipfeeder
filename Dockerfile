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
FROM ghcr.io/jvde-github/ais-catcher:edge AS build

# Build libhydrasdr (HydraSDR RFOne host library) in a dedicated stage.
# This changes rarely, so it stays cached even when the main image layers are rebuilt.
FROM ghcr.io/sdr-enthusiasts/docker-baseimage:base AS build-hydrasdr

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN set -x && \
    apt-get update && \
    apt-get install -q -y --no-install-recommends --no-install-suggests \
    git \
    make \
    gcc \
    g++ \
    cmake \
    pkg-config \
    libusb-1.0.0-dev \
    && \
    git clone https://github.com/hydrasdr/rfone_host.git --depth 1 /tmp/rfone_host && \
    mkdir -p /tmp/rfone_host/libhydrasdr/build && \
    pushd /tmp/rfone_host/libhydrasdr/build || exit 1 && \
    cmake .. -DCMAKE_INSTALL_PREFIX=/usr && \
    make -j"$(nproc)" && \
    make install DESTDIR=/tmp/hydrasdr-install && \
    popd || exit 1

FROM ghcr.io/sdr-enthusiasts/docker-baseimage:base

ARG TARGETPLATFORM TARGETOS TARGETARCH

ENV S6_KILL_FINISH_MAXTIME=10000 \
    UPDATE_PLUGINS=false

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# hadolint ignore=DL3003
RUN set -x && \
    #
    echo "TARGETPLATFORM $TARGETPLATFORM" && \
    echo "TARGETOS $TARGETOS" && \
    echo "TARGETARCH $TARGETARCH" && \
    #
    . /etc/os-release && \
    codename="$VERSION_CODENAME" && \
    # define required packages
    TEMP_PACKAGES=() && \
    KEPT_PACKAGES=() && \
    SX_PACKAGES=() && \
    #
    #SX_PACKAGES+=(sxfeeder:armhf) && \
    # SX_PACKAGES+=(aiscatcher:armhf) && \
    #
    TEMP_PACKAGES+=(gnupg) && \
    # sxfeeder is published for armhf only, so every target except linux/arm/v7
    # runs it through qemu-arm-static and must keep the emulator in the image.
    # Test TARGETPLATFORM, as the :armhf multiarch block below does: a prefix
    # test on TARGETARCH matches "arm64" as well and left arm64 with no
    # emulator and an armhf binary it cannot execute.
    if [ "$TARGETPLATFORM" != "linux/arm/v7" ]; then KEPT_PACKAGES+=(qemu-user-static); fi && \
    #
    #KEPT_PACKAGES+=(librtlsdr0) && \
    KEPT_PACKAGES+=(libairspy0) && \
    KEPT_PACKAGES+=(libhackrf0) && \
    KEPT_PACKAGES+=(libzmq5) && \
    KEPT_PACKAGES+=(libsoxr0) && \
    # KEPT_PACKAGES+=(libcurl4) && \
    if [[ "$codename" == "bookworm" ]]; then \
    KEPT_PACKAGES+=(libssl3); \
    else \
    KEPT_PACKAGES+=(libssl3t64); \
    fi && \
    KEPT_PACKAGES+=(tcpdump) && \
    KEPT_PACKAGES+=(nano) && \
    KEPT_PACKAGES+=(libpqxx-dev) && \
    KEPT_PACKAGES+=(lsb-release) && \
    KEPT_PACKAGES+=(sqlite3) && \
    KEPT_PACKAGES+=(util-linux) && \
    # openssl CLI: signs the Open Waters station token request (Ed25519)
    KEPT_PACKAGES+=(openssl) && \
    # build tools for hydrasdr (make/gcc/g++/git/cmake/pkg-config/libusb-1.0.0-dev)
    # are no longer needed here - hydrasdr is built in the build-hydrasdr stage
    #packages for getting keys
    TEMP_PACKAGES+=(dirmngr) && \
    TEMP_PACKAGES+=(gnupg) && \
    TEMP_PACKAGES+=(rsync) && \
    #
    # install packages
    apt-get update && \
    apt-get install -q -o Dpkg::Options::="--force-confnew" -y --no-install-recommends  --no-install-suggests \
    "${KEPT_PACKAGES[@]}" \
    "${TEMP_PACKAGES[@]}" \
    && \
    #
    # install shipfeeder packages
    gpg --keyserver keyserver.ubuntu.com --recv-keys 1D043681  && \
    gpg --export --armor 1D043681 | gpg --dearmor -o /etc/apt/keyrings/shipexplorer.gpg   && \
    echo "deb [signed-by=/etc/apt/keyrings/shipexplorer.gpg] https://apt.rb24.com/ bookworm main" | tee /etc/apt/sources.list.d/shipexplorer.list  && \
    #
    SX_PACKAGE_NAME="sxfeeder" && \
    if [ "$TARGETPLATFORM" != "linux/arm/v7" ]; then \
    SX_PACKAGE_NAME="${SX_PACKAGE_NAME}:armhf" && \
    dpkg --add-architecture armhf && \
    SX_PACKAGES+=(libc6:armhf) && \
    SX_PACKAGES+=(libjansson4:armhf) && \
    SX_PACKAGES+=(libprotobuf-c1:armhf) && \
    if [[ "$codename" == "bookworm" ]]; then \
    SX_PACKAGES+=(libglib2.0-0:armhf); \
    SX_PACKAGES+=(libcurl4:armhf); \
    else \
    SX_PACKAGES+=(libglib2.0-0t64:armhf); \
    SX_PACKAGES+=(libcurl4t64:armhf); \
    fi; \
    else \
    SX_PACKAGES+=(libc6); \
    SX_PACKAGES+=(libjansson4); \
    SX_PACKAGES+=(libprotobuf-c1); \
    if [[ "$codename" == "bookworm" ]]; then \
    SX_PACKAGES+=(libglib2.0-0); \
    SX_PACKAGES+=(libcurl4); \
    else \
    SX_PACKAGES+=(libglib2.0-0t64); \
    SX_PACKAGES+=(libcurl4t64); \
    fi; \
    fi && \
    #
    # The lines below would allow the apt.rb24.com repo to be access insecurely. We were using this because their key had expired
    # However, as of 1-feb-2024, the repo was updated to contain again a valid key so this is no longer needed. Leaving it in as an archifact for future reference.
    # apt-get update -q --allow-insecure-repositories && \
    apt-get update -q && \
    apt-get install -q -o Dpkg::Options::="--force-confnew" -y --no-install-recommends  --no-install-suggests --allow-unauthenticated \
    "${SX_PACKAGES[@]}" && \
    cd /tmp/ && \
    # let's curl the trixie package directly instead of using apt-get download
    if ! curl --fail -sSL "https://apt.rb24.com/pool/main/s/sxfeeder/sxfeeder_1.0.3+deb13trixie_armhf.deb" -o sxfeeder_1.0.3+deb13trixie_armhf.deb; then \
        apt-get download "${SX_PACKAGE_NAME}"; \
    fi && \
    mkdir -p /tmp/sxfeeder && \
    dpkg --fsys-tarfile sxfeeder*.deb | tar -C /tmp/sxfeeder -x && \
    cp /tmp/sxfeeder/usr/bin/sxfeeder /usr/bin/sxfeeder && \
    # work around qemu providing its own /proc/cpuinfo which causes an issue with sxfeeder not finding the serial
    if [ "$TARGETPLATFORM" != "linux/arm/v7" ]; then sed -i -e 's#/proc/cpuinfo#/proc_cpuinfo#' /usr/bin/sxfeeder; fi && \
    # qemu 11 (forky) made qemu-user-static transitional: qemu-user ships the static
    # binary as qemu-arm. Keep the qemu-arm-static name the runtime scripts call.
    if [ ! -e /usr/bin/qemu-arm-static ] && [ -e /usr/bin/qemu-arm ]; then ln -s qemu-arm /usr/bin/qemu-arm-static; fi && \
    # check that the executable works
    { qemu-arm-static /usr/bin/sxfeeder --version || /usr/bin/sxfeeder --version; } && \
    #
    # Do some other stuff
    echo "alias dir=\"ls -alsv\"" >> /root/.bashrc && \
    echo "alias nano=\"nano -l\"" >> /root/.bashrc && \
    #
    # clean up
    if [[ "${#TEMP_PACKAGES[@]}" -gt 0 ]]; then \
    apt-get remove -y "${TEMP_PACKAGES[@]}"; \
    fi && \
    apt-get autoremove -y && \
    # delete unnecessary qemu binaries to save lots of space
    { find /usr/bin -regex '/usr/bin/qemu-.*'  | grep -v qemu-arm | xargs rm -vf {} || true; } && \
    rm -rf /src/* /tmp/* /var/lib/apt/lists/*

# Add plugins from the same image as the AIS-catcher binary.
# COPY --from=build /etc/AIS-catcher/plugins/ /etc/AIS-catcher/plugins/

# Add libhydrasdr built in the dedicated stage above.
# The ldconfig in the AIS-catcher layer below also picks up these libraries.
COPY --from=build-hydrasdr /tmp/hydrasdr-install/ /

# add AIS-catcher and libairspyhf
# Add Container Version
ARG VERSION_SHA
# hadolint ignore=DL3003,SC2154,SC3044
RUN \
    --mount=type=bind,from=build,source=/,target=/build/ \
    set -x && \
    mkdir -p /etc/AIS-catcher/plugins && \
    cp -v /build/usr/bin/AIS-catcher /usr/local/bin/AIS-catcher && \
    cp -v /build/etc/AIS-catcher/plugins/* /etc/AIS-catcher/plugins && \
    find /build | grep libairspyhf | cut -d/ --complement -f1,2 | xargs --replace cp -a -T -v /build/'{}' /'{}' && \
    ldconfig && \
    true && \
    pushd /tmp && \
        branch="##BRANCH##" && \
        { [[ "${branch:0:1}" == "#" ]] && branch="main" || true; } && \
        commit="${VERSION_SHA:-local}" && commit="${commit:0:7}" && \
        [[ -n "$commit" && "$commit" != "null" ]] && \
        echo "$(TZ=UTC date +%Y%m%d-%H%M%S)_${commit}_$branch" > "/.CONTAINER_VERSION" && \
    popd && \
    rm -rf /tmp/*

COPY rootfs/ /

# Add healthcheck
HEALTHCHECK --start-period=60s --interval=120s --timeout=100s CMD ["/healthcheck/healthcheck.sh"]
