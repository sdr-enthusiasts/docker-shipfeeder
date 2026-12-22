# sdr-enthusiasts/docker-shipfeeder

[![Discord](https://img.shields.io/discord/734090820684349521)](https://discord.gg/sTf9uYF)

## Table of Contents

- [sdr-enthusiasts/docker-shipfeeder](#sdr-enthusiastsdocker-shipfeeder)
  - [Table of Contents](#table-of-contents)
  - [Adding new aggregators to Shipfeeder](#adding-new-aggregators-to-shipfeeder)
  - [Prerequisites](#prerequisites)
  - [Multi Architecture Support](#multi-architecture-support)
  - [Up-and-Running with Docker Compose](#up-and-running-with-docker-compose)
  - [Runtime Environment Variables](#runtime-environment-variables)
    - [SDR and Receiver Related Variables](#sdr-and-receiver-related-variables)
    - [Website Related Parameters](#website-related-parameters)
  - [Connecting a GPS](#connecting-a-gps)
    - [Serial GPS](#serial-gps)
    - [GPSD](#gpsd)
  - [Feeding AIS Aggregator Services](#feeding-ais-aggregator-services)
    - [Web Configuration](#web-configuration)
    - [Switching from Environment Variables to Web Config](#switching-from-environment-variables-to-web-config)
    - [Output Filtering](#output-filtering)
    - [Easy sharing with other services](#easy-sharing-with-other-services)
    - [Exchanging data with `aiscatcher.org`](#exchanging-data-with-aiscatcherorg)
    - [Configuring feeding to ShipXplorer](#configuring-feeding-to-shipxplorer)
      - [Obtaining a ShipXplorer Sharing Key](#obtaining-a-shipxplorer-sharing-key)
      - [Claiming Your ShipXplorer Receiver](#claiming-your-shipxplorer-receiver)
      - [Adding Additional Command-line Parameters to `sxfeeder`](#adding-additional-command-line-parameters-to-sxfeeder)
      - [Workaround for CPU Serial (only needed when feeding ShipXplorer with non-Raspberry Pi systems)](#workaround-for-cpu-serial-only-needed-when-feeding-shipxplorer-with-non-raspberry-pi-systems)
    - [Feeding Additional Services Using UDP](#feeding-additional-services-using-udp)
    - [Feeding Additional Services Using TCP](#feeding-additional-services-using-tcp)
    - [Feeding Additional Services Using HTTP](#feeding-additional-services-using-http)
    - [Sending AIS data to a MQTT broker](#sending-ais-data-to-a-mqtt-broker)
  - [Adding an `About` Page to the AIS-Catcher Website](#adding-an-about-page-to-the-ais-catcher-website)
  - [Logging](#logging)
  - [AIS-Catcher Web Plugin Support and AIS-Catcher Persistency](#ais-catcher-web-plugin-support-and-ais-catcher-persistency)
  - [Additional Statistics Dashboard with Prometheus and Grafana](#additional-statistics-dashboard-with-prometheus-and-grafana)
  - [Configuring 2 SDRs for Reception on Channels AB and CD](#configuring-2-sdrs-for-reception-on-channels-ab-and-cd)
  - [Aggregating multiple instances of the container](#aggregating-multiple-instances-of-the-container)
  - [Hardware requirements](#hardware-requirements)
    - [Working around ShipXplorer issues on Raspberry Pi 5](#working-around-shipxplorer-issues-on-raspberry-pi-5)
  - [Getting Help](#getting-help)
  - [Acknowledgements](#acknowledgements)
  - [License](#license)

Docker container for easily feeding many AIS aggregators, showing a local map with ships heard, etc. The container uses [AIS-Catcher](https://aiscatcher.org) and also includes [AirNav ShipXplorer](https://www.shipxplorer.com)'s `sxfeeder`. Builds and runs on `arm64`, `armv7/armhf`, and `amd64/x86`.

## Adding new aggregators to Shipfeeder

Aggregator operators and contributors: see the [aggregator contribution guide](ADDING-AGGREGATORS.md) for integration requirements, implementation instructions, tests, and a ready-to-use AI coding prompt.

## Prerequisites

We expect you to have the following:

- a piece of hardware that runs Linux. The prebuilt containers support `armhf`, `arm64`, and `amd64`. Systems with those architectures include Raspberry Pi 3B+, 4, and Linux PCs with Ubuntu.
- a dedicated RTL-SDR dongle that can receive at 160 MHz, with an appropriate antenna
- Docker must be installed on your system. If you don't know how to do that, please read [the docker install instructions](https://github.com/sdr-enthusiasts/docker-install).
- Some basic knowledge on how to use Linux and how to configure docker containers with `docker-compose`.

## Multi Architecture Support

Currently, this image should pull and run on the following architectures:

- `arm32v7`, `armv7l`, `armhf`: ARMv7 32-bit (Odroid HC1/HC2/XU4, RPi 2/3/4 32-bit)
- `arm64`, `aarch64`: ARMv8 64-bit (RPi 4 64-bit OSes)
- `amd64`, `x86_64`: X86 64-bit Linux (Linux PC)

Other architectures (Windows, Mac) are not currently supported, but feel free to see if the container builds and runs for these.
In theory, it should work, but I don't have the time nor inclination to test it.

## Up-and-Running with Docker Compose

You can find these as files here: [`docker-compose.yml` example](https://github.com/sdr-enthusiasts/docker-shipfeeder/blob/main/config-examples/docker-compose.yml.sample); [`.env` example](https://github.com/sdr-enthusiasts/docker-shipfeeder/blob/main/config-examples/.env.sample)

<details>
  <summary>&lt;&dash;&dash; Click the arrow to see the <code>docker-compose.yml</code> and <code>.env</code> examples</summary>

```yaml
services:
  shipfeeder:
    image: ghcr.io/sdr-enthusiasts/docker-shipfeeder
    container_name: shipfeeder
    hostname: shipfeeder
    restart: always
    environment:
#     general parameters:
      - VERBOSE_LOGGING=
#     ais-catcher general and website related parameters
      - AISCATCHER_EXTRA_OPTIONS=${SX_EXTRA_OPTIONS}
      - STATION_NAME=${STATION_NAME}
      - STATION_HISTORY=3600
      - BACKUP_INTERVAL=5
      - FEEDER_LONG=${FEEDER_LONG}
      - FEEDER_LAT=${FEEDER_LAT}
      - SITESHOW=on
      - PROMETHEUS_ENABLE=on
      - REALTIME=on
      - AISCATCHER_API=on
      - AISCATCHER_MCP=off
#     ais-catcher receiver-related parameters
      - RTLSDR_DEVICE_SERIAL=${RTLSDR_DEVICE_SERIAL}
      - RTLSDR_DEVICE_DESCRIPTION=${RTLSDR_DEVICE_DESCRIPTION}
      - AISCATCHER_GPS_SERIAL=${AISCATCHER_GPS_SERIAL}
      - AISCATCHER_GPSD_PORT=${AISCATCHER_GPSD_PORT}
      - RTLSDR_DEVICE_GAIN=${RTLSDR_DEVICE_GAIN}
      - RTLSDR_DEVICE_PPM=${RTLSDR_DEVICE_PPM}
      - RTLSDR_DEVICE_BANDWIDTH=${RTLSDR_DEVICE_BANDWIDTH}
      - AISCATCHER_DECODER_AFC_WIDE=${AISCATCHER_DECODER_AFC_WIDE}
#     aggregrators-related parameters
      - ADSBITALIA_STATION_ID=${ADSBITALIA_STATION_ID}
      - AIRFRAMES_STATION_ID=${AIRFRAMES_STATION_ID}
      - AISCATCHER_FEEDER_KEY=${AISCATCHER_FEEDER_KEY}
      - AISCATCHER_SHAREDATA=${AISCATCHER_SHAREDATA}
      - AISCOMMONS_UDP_PORT=${AISCOMMONS_UDP_PORT}
      - AISCOMMONS_SHAREDATA=${AISCOMMONS_SHAREDATA}
      - AISFRIENDS_UDP_PORT=${AISFRIENDS_UDP_PORT}
      - AISHUB_UDP_PORT=${AISHUB_UDP_PORT}
      - ARKSIGNAL_FEEDER_KEY=${ARKSIGNAL_FEEDER_KEY}
      - AISTRAIL_FEEDER_KEY=${AISTRAIL_FEEDER_KEY}
      - AISTRAIL_UDP_PORT=${AISTRAIL_UDP_PORT}
      - AISSEASTATS_FEEDER_KEY=${AISSEASTATS_FEEDER_KEY}
      - AISSEASTATS_URL=${AISSEASTATS_URL}
      - APRSFI_FEEDER_KEY=${APRSFI_FEEDER_KEY}
      - APRSFI_STATION_ID=${APRSFI_STATION_ID}
      - BOATBEACON_SHAREDATA=${BOATBEACON_SHAREDATA}
      - BOATBEACON_UDP_PORT=${BOATBEACON_UDP_PORT}
      - GANGWAY_UDP_PORT=${GANGWAY_UDP_PORT}
      - GANGWAY_FEEDER_KEY=${GANGWAY_FEEDER_KEY}
      - HPRADAR_UDP_PORT=${HPRADAR_UDP_PORT}
      - MARINETRAFFIC_UDP_PORT=${MARINETRAFFIC_UDP_PORT}
      - MASTCHAIN_STATION_ID=${MASTCHAIN_STATION_ID}
      - MASTCHAIN_FEEDER_KEY=${MASTCHAIN_FEEDER_KEY}
      - MYSHIPTRACKING_UDP_PORT=${MYSHIPTRACKING_UDP_PORT}
      - OPENWATERS_SHAREDATA=${OPENWATERS_SHAREDATA}
      - OPENWATERS_FEEDER_KEY=${OPENWATERS_FEEDER_KEY}
      - OPENWATERS_STATION_ID=${OPENWATERS_STATION_ID}
      - PELYR_STATION_ID=${PELYR_STATION_ID}
      - PELYR_FEEDER_KEY=${PELYR_FEEDER_KEY}
      - PELYR_UDP_PORT=${PELYR_UDP_PORT}
      - RADARVIRTUEL_FEEDER_KEY=${RADARVIRTUEL_FEEDER_KEY}
      - RADARVIRTUEL_STATION_ID=${RADARVIRTUEL_STATION_ID}
      - SANNETWORK_TCP_PORT=${SANNETWORK_TCP_PORT}
      - SDRMAP_STATION_ID=${SDRMAP_STATION_ID}
      - SDRMAP_PASSWORD=${SDRMAP_PASSWORD}
      - SKYDEX_FEEDER_KEY=${SKYDEX_FEEDER_KEY}
      - SHIPFINDER_SHAREDATA=${SHIPFINDER_SHAREDATA}
      - SHIPPINGEXPLORER_UDP_PORT=${SHIPPINGEXPLORER_UDP_PORT}
      - SHIPXPLORER_SHARING_KEY=${SHIPXPLORER_SHARING_KEY}
      - SHIPXPLORER_SERIAL_NUMBER=${SHIPXPLORER_SERIAL_NUMBER}
      - SHIPXPLORER_UDP_PORT=${SHIPXPLORER_UDP_PORT}
      - TELLTALE_UDP_PORT=${TELLTALE_UDP_PORT}
      - ULSTERRADAR_STATION_ID=${ULSTERRADAR_STATION_ID}
      - ULSTERRADAR_FEEDER_KEY=${ULSTERRADAR_FEEDER_KEY}
      - VESSELFINDER_UDP_PORT=${VESSELFINDER_UDP_PORT}
      - VESSELTRACKER_UDP_PORT=${VESSELTRACKER_UDP_PORT}
      - VESSELTRACKER_UDP_HOST=${VESSELTRACKER_UDP_HOST}
      - AISVESSELTRACKER_UDP_PORT=${AISVESSELTRACKER_UDP_PORT}
      - UDP_FEEDS=${SX_UDP_FEEDS}
#     incoming UDP data related parameters:
      - AISCATCHER_UDP_INPUTS=${AISCATCHER_UDP_INPUTS}
#     incoming TCP data related parameters:
      - AISCATCHER_TCP_INPUTS=${AISCATCHER_TCP_INPUTS}
    ports:
      - 90:80
      - "0.0.0.0:8088:8088"
      - 9988:9988/udp
      - 9988:9988/tcp
    device_cgroup_rules:
      - 'c 189:* rwm' # USB
      - 'c 166:* rwm' # USB ACM serial (ttyACM)
      - 'c 188:* rwm' # serial over USB
      - 'c 204:* rwm' # serial over GPIO
    tmpfs:
      - /tmp
    volumes:
      - "/etc/localtime:/etc/localtime:ro"
      - "/etc/timezone:/etc/timezone:ro"
      - "/opt/ais/shipxplorer/data:/data"
      - /dev:/dev:rw
```

Example accompanying `.env` file:

```ini
# ShipFeeder receiver and webpage related parameters:
FEEDER_LAT=xx.xxxxxx
FEEDER_LONG=yy.yyyyyy
RTLSDR_DEVICE_SERIAL=DEVICE-SERIAL
RTLSDR_DEVICE_DESCRIPTION=
AISCATCHER_GPS_SERIAL=
AISCATCHER_GPSD_PORT=
RTLSDR_DEVICE_GAIN=xxx
RTLSDR_DEVICE_PPM=xxx
AISCATCHER_DECODER_AFC_WIDE=on
STATION_NAME=My&nbsp;Station&nbsp;Name
#
# keys and params for aggregators:
# If you aren't feeding a specific aggregator, leave the value EMPTY or remove the parameter
ADSBITALIA_STATION_ID=xxxxx
AIRFRAMES_STATION_ID=XX-XXXXXXX-AIS
AISCATCHER_FEEDER_KEY=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
AISCATCHER_SHAREDATA=
AISCOMMONS_UDP_PORT=xxxxx
AISCOMMONS_SHAREDATA=
AISFRIENDS_UDP_PORT=xxxxx
AISHUB_UDP_PORT=xxxxx
ARKSIGNAL_FEEDER_KEY=
AISTRAIL_FEEDER_KEY=xxxxxxx
AISTRAIL_UDP_PORT=
AISSEASTATS_FEEDER_KEY=
AISSEASTATS_URL=
APRSFI_FEEDER_KEY=xxxxxxx
APRSFI_STATION_ID=MYCALL
BOATBEACON_SHAREDATA=true
BOATBEACON_UDP_PORT=
GANGWAY_UDP_PORT=
GANGWAY_FEEDER_KEY=
HPRADAR_UDP_PORT=xxxxx
MARINETRAFFIC_UDP_PORT=xxxxx
MASTCHAIN_STATION_ID=
MASTCHAIN_FEEDER_KEY=
MYSHIPTRACKING_UDP_PORT=xxxxx
OPENWATERS_SHAREDATA=true
OPENWATERS_FEEDER_KEY=
OPENWATERS_STATION_ID=My Station
PELYR_STATION_ID=
PELYR_FEEDER_KEY=
PELYR_UDP_PORT=
RADARVIRTUEL_FEEDER_KEY=xxxxxxxxx
RADARVIRTUEL_STATION_ID=
SANNETWORK_TCP_PORT=
SDRMAP_STATION_ID=xxxxxx
SDRMAP_PASSWORD=xxxxxx
SKYDEX_FEEDER_KEY=
SHIPFINDER_SHAREDATA=true
SHIPPINGEXPLORER_UDP_PORT=xxxxx
SHIPXPLORER_SHARING_KEY=xxxxxxxxxxxxxxxxxxx
SHIPXPLORER_SERIAL_NUMBER=SXTRPI00xxxx
SHIPXPLORER_UDP_PORT=
TELLTALE_UDP_PORT=xxxxx
ULSTERRADAR_STATION_ID=
ULSTERRADAR_FEEDER_KEY=
VESSELFINDER_UDP_PORT=xxxxx
VESSELTRACKER_UDP_HOST=xxxxx
VESSELTRACKER_UDP_PORT=xxxxx
AISVESSELTRACKER_UDP_PORT=xxxxx
```

Replace these parameters with the appropriate values.
You can use `rtl_test` to see which devices and device serials are connected to your machine, or `rtl_eeprom` to rename the device's serial number.

</details>

## Runtime Environment Variables

### SDR and Receiver Related Variables

For backwards compatibility reasons the SDR related variables all have `RTLSDR` in their name, even though they apply to any supported SDR where that value makes sense.

| Environment Variable | Purpose | Default value if omitted |
| ---------------------- | ------------------------------- | --- |
| `SDR_TYPE` | `RTLSDR` or `AIRSPY` or `SDRPLAY` | `RTLSDR` |
| `RTLSDR_DEVICE_SERIAL` | Serial Number of your SDR dongle | Empty |
| `RTLSDR_DEVICE_DESCRIPTION` | Description of the SDR receiver shown in AIS-catcher | |
| `RTLSDR_DEVICE_GAIN` | SDR device gain. Can also be set to `auto` (RTLSDR only) | `33` (RTLSDR) / `12` (AIRSPY) / `32` (SDRPLAY) |
| `RTLSDR_DEVICE_PPM` | PPM deviation of your SDR device | Empty |
| `RTLSDR_DEVICE_RTLAGC` | Switches AGC on/off for your RTLSDR or SDRPLAY device. | `on` |
| `RTLSDR_DEVICE_BANDWIDTH` | Channel bandwidth of the receiver | `192K` |
| `RTLSDR_DEVICE_BIASTEE` | If set to `on`, `1`, `enabled`, or `yes`, the bias-tee function of the SDR device will be switched on (only Airspy and some RTLSDR devices) | Empty |
| `AISCATCHER_CHANNELS` | Channels flag for `ais-catcher`. Set to `AB` (receive on channel AB, default value if omitted), `CD` (receive on channel CD), or `CD AB` (receive on channel CD but forward this data to aggregators saying it's channel AB; this can be used to send channels CD data to aggregators that can't handle CD data) | Empty (`AB`) |
| `AISCATCHER_DECODER_MODEL` | Decoder model number for `ais-catcher` | `2` |
| `AISCATCHER_DECODER_AFC_WIDE` | `-go AFC_WIDE` flag for `ais-catcher`. Recommended to set to `on` | `on` |
| `AISCATCHER_DECODER_FP_DS` | `-go PF_DS` flag for `ais-catcher` | Empty |
| `AISCATCHER_DECODER_PS_EMA` | `-go PS_EMA` flag for `ais-catcher` | Empty |
| `AISCATCHER_DECODER_SOXR` | `-go SOXR` flag for `ais-catcher` | Empty |
| `AISCATCHER_DECODER_SRC` | `-go SRC` flag for `ais-catcher` | Empty |
| `AISCATCHER_DECODER_DROOP` | `-go DROOP` flag for `ais-catcher` | Empty |
| `AISCATCHER_UDP_INPUTS` | Comma-separated `[address]:port[:DESCRIPTION]` UDP listeners for NMEA AIS datagrams, e.g. `:9988:Dzi feed`. Omit `address` to listen on `0.0.0.0`. Legacy `:CHANNELS` suffixes are accepted but ignored; a description may follow them. | Empty |
| `AISCATCHER_TCP_INPUTS` | Comma-separated `[address]:port[:FORMAT][:DESCRIPTION]` TCP listeners, e.g. `:5013::Dzi feed` or `:5013:N2K:Dzi feed`. Omit `address` to listen on `0.0.0.0`. `FORMAT` is `TXT` (NMEA AIS, default), `N2K` (NMEA 2000 frame lines), `BASESTATION` (BaseStation ADS-B), or `RAW1090` (raw 1090 MHz ADS-B frames). A description may also immediately follow the port when it is not a format name. | Empty |
| `AISCATCHER_GPS_SERIAL` | GPS serial device and optional baud rate, e.g. `/dev/ttyACM0:9600`. See [Connecting a GPS](#connecting-a-gps). | Empty |
| `AISCATCHER_GPSD_PORT` | GPSD host and port, e.g. `gpsd:2947`. Both are required. See [Connecting a GPS](#connecting-a-gps). | Empty |
| `AISCATCHER_EXTRA_OPTIONS` | Any additional command line parameters you wish to pass to `AIS-catcher` | Empty |
| `VERBOSE_LOGGING` | If set to a number (`0`-`5`), it's set to the `AIS-Catcher -o` [log level](https://github.com/jvde-github/AIS-catcher#usage). Any other non-empty string corresponds to `-o 2`. To silence `AIS-Catcher` logs, set this parameter to `0` | `2` (a summary is displayed every 60 seconds) |

If the `AISCATCHER_CHANNELS` and `AISCATCHER_DECODER_XXXX` parameters listed above are set, they will overwrite/remove any equivalent parameters added to the `AISCATCHER_EXTRA_OPTIONS` parameter.

Input descriptions are optional and cannot contain `:` or `,`. If a description is omitted or empty, AIS-catcher uses its default receiver name. Use an empty format field (`::DESCRIPTION`) to disambiguate TCP descriptions that match a format name. For UDP descriptions matching a legacy channel or format, use empty channel and format fields (`:::DESCRIPTION`).

Note: internally, `docker-shipfeeder` translates most of the environment variables above into an [AIS-catcher JSON configuration file](https://jvde-github.github.io/AIS-catcher-docs/usage/json-configuration/) (`/run/aiscatcher/config.json`) instead of a long command line, which `AIS-catcher` is started with using `-C`. TCP and UDP inputs use native [AIS-catcher network listeners](https://jvde-github.github.io/AIS-catcher-docs/configuration/input/udp/); their address specifies where to listen, not the remote sender. `0.0.0.0` listens on all interfaces, so any sender that can reach the port can inject data. Restrict access with a local address and network/firewall rules. The previous bridge-only `JSON_NMEA` and `JSON_FULL` input formats are not supported by these listeners. A small number of settings are still passed as regular command line parameters alongside `-C`.

### Website Related Parameters

| Environment Variable | Purpose | Default value if omitted |
| ---------------------- | ------------------------------- | --- |
| `DISABLE_WEBSITE` | If set to `true`, the AIS-Catcher website will not be available | `false` |
| `PLUGINS_FILE` | Load a file with custom javascript to override parts of the WebUI or add functionality. Map the container `/data` to any volume, place your file inside the volume and put the file name here (for example `plugins.js`) | Empty |
| `STYLES_FILE` | Load a file with custom css to override parts of the WebUI or add functionality. Map the container `/data` to any volume, place your file inside the volume and put the file name here (for example `styles.css`) | Empty |
| `STATION_NAME` | Station name displayed on stat web page | Empty |
| `STATION_LINK` | URL displayed on stat web page | Empty |
| `STATION_HISTORY` | The number of seconds of history that will be shown in plots on the website | `3600` |
| `BACKUP_INTERVAL` | How often a file with data statistics (`aiscatcher.bin`) will be written to disk, in minutes. In order to make this backup persistent, make sure to map the `/data` directory to a volume. See example in `docker-compose.yml`. | `2880` (=2 days) |
| `BACKUP_RETENTION_TIME` | Time (in days) to keep backups of `aiscatcher.bin` and plugins. Note - this only affects the backups of these files and not the active `aiscatcher.bin` or active plugins. | `30` (days) |
| `SITESHOW` | If set to anything non-empty, it will show the station location as a dot on the map | Empty |
| `FEEDER_LAT` or `SXFEEDER_LAT` (legacy) | Used for calculating ship distances on web page | Empty |
| `FEEDER_LONG` or `SXFEEDER_LON` (legacy) | Used for calculating ship distances on web page | Empty |
| `DISABLE_SHOWLASTMSG` | If set to `true`, the last NMEA0182 message option won't be shown on the website. | Empty, i.e., last message option is available on website |
| `UPDATE_PLUGINS` | Set to `true` to download web plugins from the AIS-Catcher GitHub repository. By default, plugins are copied from the bundled AIS-Catcher image at startup. | `false` |
| `PLUGIN_UPDATE_INTERVAL` | When `UPDATE_PLUGINS=true`, set this to the interval (for example, `30` (secs) or `5m` or `6h` or `3d`) to check the AIS-Catcher GitHub repository for updates to the JavaScript web plugins. Set to `0` or `off` to disable remote updates, including at startup. | `6h` |
| `REFRESHRATE` | Refresh rate of the vessel data on the web page, in msec. Larger numbers reduce web page traffic, which can become an issue if there are a large number of vessels | `2500` (msec) |
| `DISABLE_GEOJSON` | If set to `true`, no GeoJSON info will be available at <http://my_aiscatcher/geojson>. This is normally enabled if the parameter is omitted. | Empty (GeoJSON is default enabled) |
| `ADSB_CONNECTOR` | Connect to a `beast` or `raw1090` ADS-B data stream to show aircraft on your AIS map. Format: `ADSB_CONNECTOR=<format>,<hostname>,<port>[,<description>]`, for example `beast,readsb,30005,Roof ADSB`. The optional description cannot contain a comma and defaults to `ADSB Input` when omitted or empty. | Empty |
| `AISCATCHER_API` | If set to `false`/`off`/`0`/`no`, the API functionality of AISCatcher will be disabled. Otherwise it will be enabled. | `true` |
| `AISCATCHER_MCP` | If set to `true`/`on`/`0`/`yes`, AISCatcher will make an MCP server available for your AI instance to connect to. | `false` |

## Connecting a GPS

AIS-catcher can receive GPS fixes directly from a serial device or from GPSD. Choose the method that matches your setup; both settings can be used at the same time for separate inputs. AIS-catcher reads NMEA GGA, RMC and GLL sentences when the GPS has a fix. See the [AIS-catcher GPS guide](https://jvde-github.github.io/AIS-catcher-docs/advanced/GPS/) for station location, map display and troubleshooting.

With ShipFeeder's generated configuration, AIS-catcher follows GPS fixes for the default station. To share the station location on the map, set `FEEDER_LAT` and `FEEDER_LONG` as the initial position and enable `SITESHOW`; these coordinates are used until a GPS fix is available.

### Serial GPS

Set `AISCATCHER_GPS_SERIAL` to the device path, optionally followed by `:baudrate`:

```ini
AISCATCHER_GPS_SERIAL=/dev/ttyACM0:9600
```

If the baud rate is omitted, AIS-catcher defaults to 38400; set it to the rate used by your GPS. AIS-catcher documents serial rates of 9600, 19200, 38400, 57600 and 115200. For a 4800-baud GPS, use GPSD instead.

Make the device visible inside the container, for example via the sample's `/dev:/dev:rw` volume or a specific `devices` mapping, and ensure the container has permission to open it. Check the device's major number with `ls -lL /dev/ttyACM0` and allow that character-device major in `device_cgroup_rules`. The sample includes `c 166:* rwm` for `/dev/ttyACM*`, `c 188:* rwm` for `/dev/ttyUSB*`, and `c 204:* rwm` for common GPIO serial devices. Other devices can use different majors, including `4` for `/dev/ttyS*`; add the matching rule if needed.

### GPSD

Set `AISCATCHER_GPSD_PORT` to the GPSD host and port, both required:

```ini
AISCATCHER_GPSD_PORT=gpsd:2947
```

The host must be reachable from the ShipFeeder container. A Compose service name such as `gpsd` works when both services share a network. `localhost` refers to the ShipFeeder container itself, not the Docker host. GPSD must listen on an address reachable from the container.

## Feeding AIS Aggregator Services

### Web Configuration

The easiest way to configure feeding multiple aggregators is by using the web aggregator configuration page. Shipfeeder's aggregator configuration service listens on port `8088` inside the container, which is by default mapped to the same port on the host. Open <http://localhost:8088> on the Docker host, or `http://<docker-host-ip>:8088` from a computer on a trusted network.

**Security:** The interface is unauthenticated, and anyone who can reach it can view or change aggregator settings and credentials. Do not expose the configuration page to the internet!

Use the web page to enter credentials and select Enabled or Disabled for each aggregator. Non-empty Docker environment values take precedence over saved values and make the affected feeder's web fields read-only, so edit those values in Docker. A disabled aggregator stays disabled, and its saved values are retained. Saving changes restarts AIS-catcher to apply the configuration.

Web settings, including credentials, are stored in `/data/aggregators.json`. This file is sensitive: protect access to the mapped `/data` volume and any backups. Keep the volume persistent to retain settings across container recreation.

### Switching from Environment Variables to Web Config

If you have an existing setup using docker environment variables and you want to switch over to using the web config page to manage the aggregators you feed, then follow this sequence:

1. Open the web config page and press "Save changes". This will write your current configuration to disk.
2. Edit your `docker-compose.yml` file and comment out all parameters related to the aggregators. Don't erase them in case you ever want to go back to using environment variables.Note: **only** comment out the parameters related to the aggregators. Leave all other parameters as they are.
3. Restart the shipfeeder container.
4. Reload the web configuration page. Now, all the feeder passengers should still be there and can be edited.

If you ever need to roll back to using environment variables, uncomment the corresponding parameters in `docker-compose.yml` and restart the container. Note that any changes you made in the web interface will be lost!

If you need to back up your web config settings, you can do so by copying the file `.../data/aggregators.json` to a safe location. 

Each saved aggregator has a `managed_by_env` boolean. It is `true` when any non-empty Docker environment variable belonging to that aggregator is present, even if the aggregator is disabled or its configuration is incomplete. The flag is refreshed on configuration service startup and on save; it is informational and does not determine precedence or enablement.

Every successful full save records the effective aggregator settings and enabled/disabled states, including Docker environment values, even when nothing was changed on the page. After a successful save, aggregator environment variables can be removed from Compose and the container recreated; verify feeding afterward. Docker values still take precedence and keep the affected fields read-only while present. This does not migrate unrelated SDR or global settings. If any aggregator is rejected or saving fails, do not remove its environment variables until it has been saved successfully.

### Output Filtering

These settings are applied to all generated UDP, TCP, HTTP and MQTT outputs, the console and the web viewer. Set them once for the instance; setting a filter value enables AIS-catcher's output filter automatically. List values are comma-separated, without spaces. See [AIS-catcher message filtering](https://jvde-github.github.io/AIS-catcher-docs/configuration/output/message-filtering/#filter-settings) for details.

| Environment Variable | Purpose | Default |
| --- | --- | --- |
| `AISCATCHER_FILTER_ALLOW_TYPE` | Message types to allow, from 1 to 27 | All |
| `AISCATCHER_FILTER_BLOCK_TYPE` | Message types to block | None |
| `AISCATCHER_FILTER_ALLOW_REPEAT` | Repeat counter values to allow, from 0 to 3 | All |
| `AISCATCHER_FILTER_BLOCK_REPEAT` | Repeat counter values to block | None |
| `AISCATCHER_FILTER_ALLOW_MMSI` | MMSI numbers to allow | All |
| `AISCATCHER_FILTER_BLOCK_MMSI` | MMSI numbers to block | None |
| `AISCATCHER_FILTER_ALLOW_CHANNEL` | Channels to allow, e.g. `AB` | All |
| `AISCATCHER_FILTER_ID` | Station IDs to allow | All |
| `AISCATCHER_FILTER_GPS` | Include GPS messages | `true` |
| `AISCATCHER_FILTER_AIS` | Include AIS messages | `true` |
| `AISCATCHER_FILTER_REMOVE_EMPTY` | Drop messages with empty decoded JSON payloads | `false` |
| `AISCATCHER_FILTER_UNIQUE` | Suppress duplicate messages within AIS-catcher's unique interval | `true` |
| `AISCATCHER_FILTER_POSITION_INTERVAL` | Minimum seconds between position updates per vessel; `0` or `false` disables | Disabled |
| `AISCATCHER_FILTER_OWN_INTERVAL` | Minimum seconds between own-station VDO messages; `0` or `false` disables | Disabled |

Boolean values use the same enabled values as other ShipFeeder settings, such as `true`, `on`, `1`, `enabled`, and `yes`; other non-empty values are disabled. `AISCATCHER_FILTER_UNIQUE` defaults to enabled even when no other filters are set. These settings do not affect AIS-catcher's community feed or arbitrary outputs supplied through `AISCATCHER_EXTRA_OPTIONS`. Filters also apply to the internal UDP feed used for the container health check and ShipXplorer, so restrictive filters can cause the container to be marked unhealthy or limit ShipXplorer data.

AIS-catcher requires the viewer's filter to be enabled for `unique` to take effect. An enabled viewer filter uses a separate tracker and its own backup, as described in the [viewer documentation](https://jvde-github.github.io/AIS-catcher-docs/configuration/output/web-viewer/#a-viewer-with-ships-of-its-own).

### Easy sharing with other services

This table shows which parameters to set and how to obtain credentials for a number of well-known AIS aggregators. A (partial) list of these aggregators and instructions on how to get a key or port for them can be found [in this sheet](https://docs.google.com/spreadsheets/d/1W9uuuS2tGHcNENm7Ze3M1UPl2u8tMZv2N_bID6x060Y/edit?usp=sharing)

 | Name | Parameter | Default IP/DNS/URL | Feeding protocol:<br>UDP/TCP/HTTP/Other | How to register for a key or ID |
 | ---- | --------- | ------------------ | --------------------------------------- | ------------------------------- |
 | ADSB-Network (RadarVirtuel) | `RADARVIRTUEL_FEEDER_KEY` or<br/>`RADARVIRTUEL_STATION_ID` | https://ais.adsbnetwork.com/ingester/insert/lourd | HTTP | Use your station ID from your RadarVirtuel ADSB deployment for `RADARVIRTUEL_STATION_ID`. If you have a RadarVirtuel feeder key, set `RADARVIRTUEL_FEEDER_KEY`; it is sent as HTTP Basic credentials in the form `shipfeeder:$RADARVIRTUEL_FEEDER_KEY`, and the station ID is optional when the key is set. If you don't have a RadarVirtuel ADSB deployment, then email <support@adsbnetwork.com> with your request to join. If you receive an `ais-catcher` string like this: `-H http://ais.adsbnetwork.com/ingester/insert/lourd ID ABCD1 INTERVAL 15 LAT llll LON oooo RESPONSE off`, then simply set `RADARVIRTUEL_STATION_ID` to `ABCD1` and ignore the rest |
 | ADSBItalia | `ADSBITALIA_STATION_ID` | [https://adsbitalia.it/api/ais](https://adsbitalia.it/api/ais) | HTTP | No signup needed. `ADSBITALIA_STATION_ID` is a self-chosen station name. Map: [adsbitalia.it/marine](https://adsbitalia.it/marine/) |
 | Airframes | `AIRFRAMES_STATION_ID` | [http://feed.airframes.io:5599](http://feed.airframes.io:5599) | HTTP | No signup needed. `AIRFRAMES_STATION_ID` is a self-chosen ID that has the form of `II-STATIONNAME-AIS`, where `II` are the initials of the owner's name, and `STATIONNAME` is a self-chosen station name (A-Z, 0-9 only please) |
 | AIS-Catcher | `AISCATCHER_SHAREDATA=true`<br>`AISCATCHER_FEEDER_KEY` | | Other | See [Exchanging data with `aiscatcher.org`](#exchanging-data-with-aiscatcherorg) Browse to <https://www.aiscatcher.org/addstation_ac> and obtain a Sharing Key. Then set this key as the value for the `AISCATCHER_FEEDER_KEY` parameter. Only use `AISCATCHER_SHAREDATA` if you cannot obtain a key for some reason |
 | [AIS Commons](https://aiscommons.org/) | `AISCOMMONS_UDP_PORT` or<br/>`AISCOMMONS_SHAREDATA=true` | ingest.aiscommons.org | UDP | Register at [aiscommons.org](https://aiscommons.org/register) and set `AISCOMMONS_UDP_PORT` to your station's port (sent as JSON with signal level, frequency offset and receiver timestamp; an entry in `UDP_FEEDS` sends plain NMEA). Or set `AISCOMMONS_SHAREDATA=true` for the open port, no account: the station shows on the public map, without data access. [Guide](https://aiscommons.org/docs/feeding/shipfeeder), [terms](https://aiscommons.org/terms), [privacy](https://aiscommons.org/privacy) |
 | AIS Friends | `AISFRIENDS_UDP_PORT` | `ais.aisfriends.com` | UDP | Sign up at [AIS Friends](https://www.aisfriends.com/register) to receive a dedicated UDP port by email |
 | AISHub | `AISHUB_UDP_PORT` | [data.aishub.net](http://data.aishub.net) | UDP | [https://www.aishub.net/join-us](https://www.aishub.net/join-us) |
 | AIS Trail | `AISTRAIL_FEEDER_KEY` or<br/>`AISTRAIL_UDP_PORT` | [https://api.aistrail.com/feed](https://api.aistrail.com/feed) or<br/>feed.aistrail.com | HTTP / UDP | Register your station at [https://app.aistrail.com/stations/new](https://app.aistrail.com/stations/new) (no account required). Set `AISTRAIL_FEEDER_KEY` to your station key to feed over HTTPS (recommended), or set `AISTRAIL_UDP_PORT` to your assigned UDP port. Please use either HTTP or UDP, but not both! |
 | [AISSeaStats](https://github.com/Crchlnn/AISSeaStats/) | `AISSEASTATS_FEEDER_KEY`<br/>`AISSEASTATS_URL` | `http://ais-app-1` | HTTP | Set the feeder key from your AISSeaStats installation and set `STATION_NAME` for the station ID. `AISSEASTATS_URL` defines the target container and port (for example, <http://ais-app-1:8080>); the default works when AISSeaStats is set up according to its instructions on the same Docker network as ShipFeeder. |
 | [ArkSignal](https://arksignal.net/) | `ARKSIGNAL_FEEDER_KEY` | [https://arksignal.net/ais/push/$ARKSIGNAL_FEEDER_KEY](https://arksignal.net/ais/push/$ARKSIGNAL_FEEDER_KEY) | HTTPS | Sign up at [ArkSignal](https://arksignal.net/my/ais) and set `ARKSIGNAL_FEEDER_KEY` to the key provided there. ShipFeeder sends the AIS-catcher feed using gzip compression, the `MINIMAL` protocol, and a 30-second interval without expecting a response. |
 | [APRS.fi](http://APRS.fi) | `APRSFI_FEEDER_KEY`<br>`APRSFI_STATION_ID` | [http://aprs.fi/jsonais/post/$APRS_FEEDER_KEY](http://aprs.fi/jsonais/post/$APRS_FEEDER_KEY) | HTTP | Get AIS Password (`APRSFI_FEEDER_KEY`) at [https://aprs.fi/?c=account](https://aprs.fi/?c=account). Use your Ham Radio callsign for `APRSFI_STATION_ID`. Both fields are mandatory. |
 | BoatBeacon (aka Pocket Mariner) | `BOATBEACON_SHAREDATA=true` or<br/> `BOATBEACON_UDP_PORT` or<br/> `BOATBEACON_TCP_PORT` | [boatbeaconapp.com:5322](http://boatbeaconapp.com:5322) | UDP / TCP | [https://pocketmariner.com/ais-ship-tracking/cover-your-area/set-up-and-ais-shore-station/](https://pocketmariner.com/ais-ship-tracking/cover-your-area/set-up-and-ais-shore-station/) - set `BOATBEACON_SHAREDATA=true` to feed without any key or assigned port, or set your assigned UDP or TCP port in the respective parameter |
 | Gangway AIS | `GANGWAY_FEEDER_KEY` or<br/>`GANGWAY_UDP_PORT` | [https://ais.gangway.app/api/ingest](https://ais.gangway.app/api/ingest) or<br/>ais.gangway.app | HTTPS / UDP | Sign up first at [https://gangwayais.com/ais/feed/](https://gangwayais.com/ais/feed/) and accept the [Station Agreement](https://gangwayais.com/legal/station/). Use the feeder key for HTTPS (`https://ais.gangway.app/api/ingest?key=...`) or the dedicated UDP port for UDP. HTTP sends gzip-compressed AIS-catcher JSON every 30 seconds. |
 | HPRadar | `HPRADAR_UDP_PORT` | [aisfeed.hpradar.com](http://aisfeed.hpradar.com) | UDP | |
 | MarineTraffic | `MARINETRAFFIC_UDP_PORT` or<br/>`MARINETRAFFIC_TCP_PORT` | 5.9.207.224 | UDP / TCP | [https://www.marinetraffic.com/en/join-us/cover-your-area](https://www.marinetraffic.com/en/join-us/cover-your-area) Please use either the UDP option or the TCP option as instructed by MarineTraffic, but don't use both! |
 | MLAT.uk | `MLATUK_SHAREDATA=true` | feed.mlat.uk:50001 | UDP | [https://shipfinder.co/about/coverage/](https://www.mlat.uk/contribute#ais) |
 | MastChain | `MASTCHAIN_STATION_ID` and<br/>`MASTCHAIN_FEEDER_KEY` | [https://api.mastchain.io/api/upload](https://api.mastchain.io/api/upload) | HTTPS | Add a station at [MastChain](https://app.mastchain.io/) and select "Set up a DIY station". Set `MASTCHAIN_STATION_ID` to your account email and `MASTCHAIN_FEEDER_KEY` to the station token shown in Station Settings. ShipFeeder sends the AIS-Catcher JSON feed every 60 seconds over HTTPS. |
 | MyShipTracking | `MYSHIPTRACKING_UDP_PORT` or<br/>`MYSHIPTRACKING_TCP_PORT` | 178.162.215.175 | UDP / TCP | [https://www.myshiptracking.com/help-center/contributors/add-your-station](https://www.myshiptracking.com/help-center/contributors/add-your-station) By default, you should use UDP to feed, unless you are specifically asked to use TCP by the company. Do not use both! |
 | [Open Waters](https://openwaters.io/ais/) | `OPENWATERS_SHAREDATA=true` or<br/>`OPENWATERS_FEEDER_KEY` and <br/>`OPENWATERS_STATION_ID` | ais.openwaters.io (MQTT)<br/>udp.ais.openwaters.io:10110 (UDP) | MQTT over WebSocket (UDP fallback) | No sign-up needed. Setting `OPENWATERS_SHAREDATA` or `OPENWATERS_FEEDER_KEY` enables feeding. The container creates a station key once, obtains a free token signed by that key, stores both on your mapped volume in `/data/openwater-creds` (save it in case you ever need to rebuild your system), and feeds over MQTT in real time. If no token can be obtained (e.g., offline at startup) it falls back to anonymous UDP feeding with a warning in the log. Optionally set `OPENWATERS_FEEDER_KEY` to import a token from a previous deployment (takes precedence and enables feeding even without `OPENWATERS_SHAREDATA`), and `OPENWATERS_STATION_ID` to set a display name for your station on the map. To request a new token, delete the `/data/openwater-creds` file and restart the container. The container tells Open Waters its software and image version, as `docker-shipfeeder/<image version>`: in the `User-Agent` when it requests a token, and as the MQTT client id of the feed |
 | Pelyr | `PELYR_STATION_ID` and<br/>`PELYR_FEEDER_KEY` or<br/>`PELYR_UDP_PORT` | [https://ingest.pelyr.com/v1/aiscatcher](https://ingest.pelyr.com/v1/aiscatcher) or<br/>`udp.pelyr.com` | HTTPS / UDP | Register your station at [Pelyr](https://dashboard.pelyr.com/). Set both `PELYR_STATION_ID` and `PELYR_FEEDER_KEY` to feed over HTTPS (preferred), or set `PELYR_UDP_PORT` to your assigned UDP port. When both methods are configured, HTTPS is used and UDP is not added. |
 | SDRMap | `SDRMAP_STATION_ID`<br />`SDRMAP_PASSWORD` | [https://ais.feed.sdrmap.org/](https://ais.feed.sdrmap.org/) | HTTP | See here for instructions to get your STATION_ID and PASSWORD: <https://github.com/sdrmap/docs/wiki/2.1-Feeding#request-api-credentials> |
 | [Skydex](https://skydex.online/) | `SKYDEX_FEEDER_KEY` | [https://skydex.online/api/ais/feed](https://skydex.online/api/ais/feed) | HTTP | Get a station key at <https://skydex.online/feed> (choose AIS). ShipFeeder sends it as a Bearer token over HTTPS with gzip and a 15-second interval. HTTP only; UDP is not configured. |
 | [SanNetwork](https://www.sannetwork.net/) | `SANNETWORK_TCP_PORT` | ingest.sannetwork.net | TCP | Register an AIS receiver at [SanNetwork](https://www.sannetwork.net/) and set `SANNETWORK_TCP_PORT` to the TCP port assigned to that receiver. ShipFeeder sends the standard AIS stream over TCP. |
 | ShipFinder | `SHIPFINDER_SHAREDATA=true` | [ais.shipfinder.co.uk:4001](http://ais.shipfinder.co.uk:4001/) | UDP | [https://shipfinder.co/about/coverage/](https://shipfinder.co/about/coverage/) |
 | ShippingExplorer | `SHIPPINGEXPLORER_UDP_PORT` or<br/>`SHIPPINGEXPLORER_TCP_PORT` | 144.76.54.111 | UDP or TCP | Request UDP port at [https://www.shippingexplorer.net/en/contact](https://www.shippingexplorer.net/en/contact) By default, you should use UDP to feed, unless you are specifically asked to use TCP by the company. Do not use both! |
 | ShipXplorer | `SHIPXPLORER_SHARING_KEY` or `SHARING_KEY` (legacy)<br>`SHIPXPLORER_SERIAL_NUMBER` or `SERIAL_NUMBER` (legacy) | | Other | See [Obtaining a ShipXplorer Sharing Key](#obtaining-a-shipxplorer-sharing-key) |
 | ShipXplorer (alt. config with UDP) | `SHIPXPLORER_UDP_PORT` | hub.shipxplorer.com | UDP | Alternative way to feed ShipXplorer via UDP instead of via a Sharing Key. Please use one or the other, but not both! Sign up at [https://www.shipxplorer.com/addcoverage](https://www.shipxplorer.com/addcoverage) and select "I want to share with: NMEA over UDP" |
 | Telltale | `TELLTALE_UDP_PORT` | [ais.telltaleapp.ca](https://telltaleapp.ca) | UDP | Sailing race tracker. Sign in at [https://telltaleapp.ca/stations/ais](https://telltaleapp.ca/stations/ais), add a station, and use the UDP port it gives you |
 | UlsterRadar | `ULSTERRADAR_STATION_ID` and<br/>`ULSTERRADAR_FEEDER_KEY` | [https://ulsterradar.com/api/ais_ingest.php](https://ulsterradar.com/api/ais_ingest.php) | HTTPS | Sign up at [https://ulsterradar.com/add-ais](https://ulsterradar.com/add-ais). Enter the station ID and feeder key from the signup confirmation. ShipFeeder sends AIS-catcher decoded JSON every 30 seconds over HTTPS with gzip compression. |
 | VesselFinder | `VESSELFINDER_UDP_PORT` or<br/>`VESSELFINDER_TCP_PORT` | [ais.vesselfinder.com](http://ais.vesselfinder.com) | UDP / TCP | [https://stations.vesselfinder.com/become-partner](https://stations.vesselfinder.com/become-partner) By default, you should use UDP to feed, unless you are specifically asked to use TCP by the company. Do not use both! |
 | AisVesselTracker (Voyage Radar) | `AISVESSELTRACKER_UDP_PORT` | ais.aisvesseltracker.com | UDP | Sign up at [AisVesselTracker](https://aisvesseltracker.com/account?section=stations), configure a station's dedicated UDP feed, and set `AISVESSELTRACKER_UDP_PORT` to the port provided by the service. |
 | VesselTracker | `VESSELTRACKER_UDP_HOST` and `VESSELTRACKER_UDP_PORT` or<br/>`VESSELTRACKER_TCP_HOST` and `VESSELTRACKER_TCP_PORT` | aisstaging.vesseltracker.com | UDP or TCP | [https://www.vesseltracker.com/en/static/antenna-partner.html](https://www.vesseltracker.com/en/static/antenna-partner.html) By default, you should use UDP to feed, unless you are specifically asked to use TCP by the company. Set `VESSELTRACKER_UDP_HOST` to `hostname:port` or `ipaddress:port`, using the values provided to you by VesselTracker. |

Note: for all parameters `SERVICE_UDP_PORT` (and similarly for `SERVICE_TCP_PORT` where supported), you may use one of the following formats:

- `- SERVICE_UDP_PORT=1234` --> use UDP port 1234
- `- SERVICE_UDP_PORT=hostname:1234` or `- SERVICE_UDP_PORT=ip_addr:1234` --> use the hostname or ip address instead of the one indicated in the table, and UDP port 1234

For services that do not need any UDP ports or credentials, you can simply set `- SERVICE_SHAREDATA=true`. However, if you want to use a non-default port and/or hostname/ip, you can set also `SERVICE_UDP_PORT` (as shown above) for that service. Order of preference:

- if `SERVICE_UDP_PORT` is defined --> use this UDP port regardless of the value of `SERVICE_SHAREDATA`
- if `SERVICE_SHAREDATA` is set to `true` and `SERVICE_UDP_PORT` is not defined --> use the default UDP port to feed `SERVICE`
- if `SERVICE_TCP_PORT` is defined --> use this TCP port in addition to any UDP port (or `SHAREDATA` setting). Warning - this may cause duplicate feeding to the aggregator


### Exchanging data with `aiscatcher.org`

[aiscatcher.org](https://aiscatcher.org) is an exchange of AIS NMEA data. If you share your data with this server, you automatically receive data about other ships in return. **We recommend switching this on for an optimal viewing experience.**
You can enable it by obtaining a Sharing Key from <https://www.aiscatcher.org/addstation_ac> and adding it to the `AISCATCHER_FEEDER_KEY` parameter in the environment section of your `shipfeeder` service section in `docker-compose.yml`.

```yaml
- AISCATCHER_FEEDER_KEY=xxxxxxxx
```

### Configuring feeding to ShipXplorer

#### Obtaining a ShipXplorer Sharing Key

**ATTENTION** Raspberry Pi 5 users (only) should read [Working around ShipXplorer issues on Raspberry Pi 5](#working-around-shipxplorer-issues-on-raspberry-pi-5) before proceeding!

First-time users should obtain a ShipXplorer sharing key.
In order to obtain a ShipXplorer sharing key, on the first run of the container, it will generate a sharing key and print this to the container log. If you can't find it, you can also copy and paste this command:

```bash
timeout 180s docker run \
    --rm \
    -it \
    --entrypoint /usr/bin/get-creds \
    ghcr.io/sdr-enthusiasts/docker-shipfeeder:latest
```

This will run the container for 3 minutes, allowing a sharing key to be generated.
Shortly after, you will see something like this:

```text
WARNING: SHARING_KEY or SERIAL_NUMBER environment variable was not set!
Please make sure you note down the keys generated and update your docker-compose.yml with these values.
Set environment var SHARING_KEY to the new key displayed below - this is the long hex number
Set environment var SERIAL_NUMBER to the Serial Number displayed below - this is the SXTRPIxxxxxx string
They must be set for this container to run.
Please set it and restart the container.

[2022-11-01 19:48:19]  Your new key is f1xxxxxxxxxxxxxxxxxxxxxxxx57 and Serial Number (SN) is SXTRPIxxxxxx.
Please save this key for future use. You will have to know this key to link this receiver to your account
in https://www.shipxplorer.com/. This key is also saved in configuration file (/etc/sxfeeder.ini)
```

You can wait for the 3 minutes to pass, or you can press CTRL-C now to finish.
Take a note of the Sharing Key (`f1...57` - yours will be a different number) and the Serial Number (`SXTRPIxxxxxx`), and add these to the `SHIPXPLORER_SHARING_KEY` and `SHIPXPLORER_SERIAL_NUMBER` parameters of your `docker-compose.yml` file.

If you're not a first time user and are migrating from another installation, you can retrieve your sharing key by doing this:

- SSH onto your existing receiver and run the command `cat /etc/sxfeeder.ini`

The `key` and `sn` lines show your current credentials

#### Claiming Your ShipXplorer Receiver

Once your container is up and running, you should claim your receiver.

1. Go to <https://www.shipxplorer.com>
2. Create an account or sign in
3. Claim your receiver by visiting <https://www.shipxplorer.com/addcoverage> and following the instructions

Note - you will need your `SHARING_KEY` and the location of your feeder (coordinates or pick on map). As of now, it appears that you don't need your SN or Public IP address.

#### Adding Additional Command-line Parameters to `sxfeeder`

`sxfeeder` is the binary component that is used to feed data to ShipXplorer. Normally, you don't have to interact with it, but exceptional circumstances may arise where you would like to add additional command line parameters to this program. You can do so, by adding them as follows:

| Environment Variable | Purpose | Default value if omitted |
| --- | --- | --- |
| `SXFEEDER_EXTRA_OPTIONS` | Any additional command line parameters you wish to pass to `sxfeeder` | Empty |

#### Workaround for CPU Serial (only needed when feeding ShipXplorer with non-Raspberry Pi systems)

The `sxfeeder` binary effectively greps for `serial\t\t:` in your `/proc/cpuinfo` file, to determine the RPi's serial number.

For systems that don't have a CPU serial number in `/proc/cpuinfo`, we can "fudge" this by generating a replacement `cpuinfo` file with a random serial number. To do this, copy and paste the following on your host machine:

```bash
sudo mkdir -m777 -p /opt/shipfeeder/cpuinfo
sudo install -m 666 /proc/cpuinfo /opt/shipfeeder/cpuinfo/
echo -e "serial\t\t: $(hexdump -n 8 -e '4/4 "%08X" 1 "\n"' /dev/urandom | tr '[:upper:]' '[:lower:]')" >> /opt/shipfeeder/cpuinfo/cpuinfo
```

You can now map this file into your container:

- If using docker run, simply add `-v /opt/shipfeeder/cpuinfo/cpuinfo:/proc/cpuinfo` to your command.
- If using docker-compose, add the following to the `volumes:` section of your shipfeeder container definition:

```yaml
  - /opt/shipfeeder/cpuinfo/cpuinfo:/proc/cpuinfo
```

### Feeding Additional Services Using UDP

If you want to feed an additional AIS aggregator using UDP, add a comma-separated list of `hostname:port` destinations to `UDP_FEEDS`. Optional AIS-catcher output settings may follow each port, separated by spaces or colons, e.g. `UDP_FEEDS=10.0.0.107:9988 JSON on,ais.example.org:10110:MSGFORMAT:NMEA`. `JSON on` is the legacy setting for JSON-wrapped NMEA (`MSGFORMAT JSON_NMEA`). Commas separate destinations, so option values cannot contain commas. Invalid ports or options stop startup with an error. Shared `AISCATCHER_FILTER_*` settings and generated connection metadata take precedence over conflicting per-feed options.

Each generated `udp`, `tcp`, `http`, and `mqtt` connection in `/run/aiscatcher/config.json` includes `description` and `link` fields. Known aggregators use their service name and public page; other destinations get a generic protocol/endpoint description and a link derived from the connection address. HTTP links point to the endpoint's origin, and MQTT links omit credentials. No additional environment variables are required.

For example:

```yaml
- UDP_FEEDS=1.2.3.4:9999,ais.aggregator.org:1234
```

### Feeding Additional Services Using TCP

If you want to feed an additional AIS aggregator using TCP, add a comma-separated list of `hostname:port` destinations to `TCP_FEEDS`. Optional AIS-catcher output settings may follow each port, separated by spaces or colons, e.g. `TCP_FEEDS=ais.example.org:8888 MSGFORMAT JSON_NMEA`. The same comma, validation, and precedence rules as `UDP_FEEDS` apply.

For example:

```yaml
- TCP_FEEDS=1.2.3.4:8888,ais.aggregator.org:4321
```

### Feeding Additional Services Using HTTP

To feed additional AIS aggregators that are not listed above using HTTP, you first need to create an AIS feeder account at that service. They will provide you with a URL and any additional parameters you need to configure AIS-Catcher. For example:

```yaml
- AISCATCHER_EXTRA_OPTIONS=-H http://1.2.3.4/test ID my_station_name INTERVAL 30 RESPONSE off
```

Note: if you want to feed multiple HTTP aggregators, you can simply append each feeder string to the `AISCATCHER_EXTRA_OPTIONS` variable with a space in between them. For example:

```yaml
- AISCATCHER_EXTRA_OPTIONS=-H http://5.6.7.8/test/post/aBcDeFgHiJkL ID MYSTATION PROTOCOL aprs INTERVAL 30 RESPONSE off -H http://1.2.3.4/test ID my_station_name INTERVAL 30 RESPONSE off JSON on
```

HTTP outputs created from the built-in aggregator settings receive the same generated `description` and `link` fields in the JSON configuration.

### Sending AIS data to a MQTT broker

Shipfeeder supports sending AIS data to a MQTT broker. This is done by setting the MQTT broker's URL in the `AISCATCHER_MQTT_URL` parameter, and (optionally) adding values to the parameters listed below.

| Environment Variable | Purpose | Default value if omitted |
| --- | --- | --- |
| `AISCATCHER_MQTT_URL` | MQTT Broker's URL. This often has the format of `mqtt://username:password@ipaddress:1883`. When left empty, MQTT is disabled. Note - the `ipaddress` can be an IP Address or hostname that is resolved by the container. When using IP addresses, avoid using internal IP addresses like `128.0.0.1` because they point at the container itself. Instead, if your MQTT broker runs on your host system, use the IP address that is rendered when you do `hostname -I \| awk '{print $1}'` on the command line | Empty |
| `AISCATCHER_MQTT_CLIENT_ID` | (Optional) `CLIENT_ID` value that is passed to the MQTT Broker. For example, `aiscatcher`. | Empty |
| `AISCATCHER_MQTT_QOS` | (Optional) QOS (Quality of Service) value that is passed to the MQTT Broker. For example, `0`. | Empty |
| `AISCATCHER_MQTT_TOPIC` | (Optional) MQTT Topic that is passed to the MQTT Broker. For example, `data/ais`. | Empty |
| `AISCATCHER_MQTT_MSGFORMAT` | (Optional) Message Format indicator for the messages passed to the MQTT Broker. The following values are supported: `NMEA`, `NMEA_TAG`, `FULL`, `JSON_NMEA`, `JSON_SPARSE` `JSON_FULL` | `JSON_FULL` |

Note - if you want to configure ShipFeeder to *receive* AIS data from a MQTT broker, you can do this by adding (for example) the following to the `AISCATCHER_EXTRA_OPTIONS` parameter:

```yaml
AISCATCHER_EXTRA_OPTIONS=-t mqtt://hostname:port -gt TOPIC data/ais USERNAME admin PASSWORD password
```

## Adding an `About` Page to the AIS-Catcher Website

You can add an About page to the AIS-Catcher Website by placing a file called `about.md` in the `/data` directory of the container. If you mapped this directory to a volume as shown in the example, the file as seen from the host system would be `/opt/ais/shipfeeder/about.md`.
You can format the text in this file using [Markdown](https://www.markdownguide.org/cheat-sheet/).

## Logging

- All processes are logged to the container's stdout, and can be viewed with `docker logs [-f] container`.
- Your parameters are passed to the `aiscatcher` receiver component of the container as a JSON file. You can inspect this JSON file with this command: `docker exec -it shipfeeder cat /run/aiscatcher/config.json`. Note that this JSON file contains your feeder keys and credentials, so be careful exposing this data to others.

## AIS-Catcher Web Plugin Support and AIS-Catcher Persistency

We recommend mapping a volume (as shown in the sample `docker-compose.yml` file in this repo) to the `/data` directory. This will ensure that AIS-Catcher data will persist across restarts and container recreation.

Web Plugins for AIS-Catcher can be placed in the `/data/plugins` directory.

At each container start, bundled plugins are copied from `/etc/AIS-catcher/plugins` to `/data/plugins` so they match the AIS-Catcher binary in the image. Existing files with the same names are replaced if their contents differ, with numbered backups retained. Custom plugins with other names are preserved. This also happens when `PLUGIN_UPDATE_INTERVAL` is `0` or `off`.

Automatic downloads from GitHub are disabled by default. To opt in, set `UPDATE_PLUGINS=true`; `PLUGIN_UPDATE_INTERVAL` defaults to `6h`. Downloaded plugins may require a newer AIS-Catcher version than the one in your image.

## Additional Statistics Dashboard with Prometheus and Grafana

See [this readme](README-grafana.md) for information on how to set up and configure a Grafana stats dashboard for use with shipfeeder.
Make sure to set this parameter to enable Prometheus data for the container:

| Environment Variable | Purpose | Default value if omitted |
| --- | --- | --- |
| `PROMETHEUS_ENABLE` | If set to `true`, enables Prometheus data at `/metrics` on the webserver. | Empty (disabled) |

## Configuring 2 SDRs for Reception on Channels AB and CD

If you want `shipfeeder` to use 2 SDRs to listen to AIS Channels AB and CD at the same time, you can do the following

- Configure your first SDR (for use with channels AB) via the "normal" [`RTLSDR_DEVICE_XXXX` parameters](#sdr-and-receiver-related-variables)
- Configure the second SDR using the `AISCATCHER_EXTRA_OPTIONS` parameter as follows (replace `SDR2-SERIAL` with the Serial Number of your second SDR):

```yaml
- AISCATCHER_EXTRA_OPTIONS=-d SDR2-SERIAL -p 2 -a 192K -c CD -gr tuner auto rtlagc ON -v 60
```

- Subsequently, you can also add separate web pages for each SDR individually. The "normal" web interface on port `80` will show the combined receivers, while the following adds new web interfaces on ports `81` for your Channels AB receiver, and on port `82` for your Channels CD receiver. You can add this to the end of the `AISCATCHER_EXTRA_OPTIONS` parameter, replacing `SDR1_SERIAL` and `SDR2_SERIAL` with the two serial IDs of the SDRs, and adjusting the other parameters as appropriate:

```yaml
- AISCATCHER_EXTRA_OPTIONS=... -N 81 GROUPS_IN 1 STATION SDR1-SERIAL FILE /data/aiscatcher-ab.bin PLUGIN_DIR /data/plugins BACKUP 5 HISTORY 3600 STATION_LINK https://my.ais-station.com LAT xx.xxxx LON yy.yyyy SHARE_LOC on MSG on REALTIME on -N 82 GROUPS_IN 2 STATION SDR2_SERIAL FILE /data/aiscatcher-cd.bin PLUGIN_DIR /data/plugins BACKUP 5 HISTORY 3600 STATION_LINK https://my.ais-station.com LAT xx.xxxx LON yy.yyyy SHARE_LOC on MSG on REALTIME on
```

## Aggregating multiple instances of the container

Sometimes it's convenient to aggregate the data of multiple instances of the container into a single one, and then feed the AIS aggregators from this "central" instance. An example of this is when you have a SDR receiving from channels AB in one instance, and a SDR receiving from channels CD in a separate instance on another machine. (If you have both SDRs on the same machine, you can use a single container instance for both of them as described above). In our case, you'd want to send the data from channels CD to the instance that receives channels AB, and then use that machine to disperse the data to the various services, show its webpage, etc.

Do the following. We are assuming that the hostname/container name for the instance receiving channels AB is `shipfeeder_ab` and the hostname/container name for the instance receiving channels CD is `shipfeeder_cd`. Your names may vary.

- In the section of the `docker-compose.yml` file for `shipfeeder_cd`, make sure to add the following to the `UDP_FEEDS` parameter. Make sure that you replace `target_machine` with the IP or hostname of the machine where `shipfeeder_ab` runs:

```yaml
    - UDP_FEEDS=target_machine:9988
```

- In the section of the `docker-compose.yml` file for `shipfeeder_ab`, listen on all interfaces for the incoming UDP feed:

```yaml
    - AISCATCHER_UDP_INPUTS=:9988
```

- In addition, in the `docker-compose.yml` section for `shipfeeder_ab`, forward the UDP port to the container:

```yaml
    ports:
      [...]
      - "0.0.0.0:8088:8088"
      - 9988:9988/udp
```

Once you have done this, and after you recreate the containers, the `shipfeeder_cd` instance will now forward its data to `shipfeeder_ab`, and `shipfeeder_ab` will aggregate this data, display it on the AIS-Catcher map and tables, and forward it to any service you may have configured for it.

## Hardware requirements

AIS data is transmitted in the 160 MHz band, for which you'd need a suitable antenna. Note -- ADSB/UAT antennas will definitely not work!
You would need a RTL-SDR dongle, potentially with an LNA, and potentially with a filter. The filter must be dedicated to the 160 MHz band. Dongles with built-in filters for the ADSB or UAT bands won't work.
Last - the software will run on a Raspberry Pi 3B+ or 4, with Raspberry Pi OS, Ubuntu, or a similar Debian-based operating system. It will also run on X86 (Linux PC) systems with Ubuntu. The prebuilt Docker container will work on `armhf`/`arm64` (`aarch64`) /`x86_64` (`amd64`) architectures. You may be able to build containers for other systems, but for that you're on your own.

### Working around ShipXplorer issues on Raspberry Pi 5

If you use ShipXplorer as recommended in [Configuring feeding to ShipXplorer](#configuring-feeding-to-shipxplorer), the container internally uses a binary called `sxfeeder` to send data to the ShipXplorer service. This binary is provided as closed-source by AirNav (the company that operates ShipXplorer) and is only available in `armhf` (32-bits) format using 4kb kernel pages. This will work well on Raspberry Pi 3B+, 4B, and other ARM-based systems that use either 32-bits or 64-bits Debian Linux with a 4kb kernel page size.

Debian Linux for Raspberry Pi 5 uses by default a kernel with 16kb page sizes, and this is not compatible with the `sxfeeder` binary. You will see this in your container logs:

```text
2024-05-23T23:15:48.998327000Z [2024-05-24 01:15:48.998][sxfeeder] Starting: /usr/bin/sxfeeder
2024-05-23T23:15:49.003069000Z [2024-05-24 01:15:49.002][sxfeeder] FATAL: sxfeeder cannot be run natively, and QEMU is not available. You cannot use this container
2024-05-23T23:15:49.004680000Z [2024-05-24 01:15:49.004][sxfeeder] FATAL: on this system / architecture. Feel free to file an issue at https://github.com/sdr-enthusiasts/docker-shipxplorer/issues
2024-05-23T23:15:49.006086000Z [2024-05-24 01:15:49.005][sxfeeder] FATAL: Cannot initiate feeder to ShipXplorer.
```

You can check your kernel page size with this command: `getconf PAGE_SIZE` . If the value returned is 4096, then all is good. If it is something else (for example 16384 for 16kb page size), you will need to implement one of the following work-arounds. You should implement either of them; it's not necessary to implement both:

- Add the following to `/boot/firmware/config.txt` (Debian 12 Bookworm or later) or `/boot/config.txt` (Debian 11 Bullseye or earlier) to use a kernel with page size of 4kb. This will make CPU use across your Raspberry Pi 5 slightly less efficient, but it will solve the issue for many software packages that have [the same issue](https://github.com/raspberrypi/bookworm-feedback/issues/107). After changing this, you must reboot your system for it to take effect:

  ```config
  kernel=kernel8.img
  ```

- Feed ShipXplorer with UDP instead of with a Sharing Key. To do this:
  - Browse to [https://www.shipxplorer.com/addcoverage](https://www.shipxplorer.com/addcoverage) and select "*I want to share with: NMEA over UDP*"
  - Follow the instructions until you are issued a hostname and UDP port number
  - set this environment variable in your `docker-compose.yml` file: `SHIPXPLORER_UDP_PORT=portnumber` (replace `portnumber` with the UDP port you were assigned) and remove `SHIPXPLORER_SHARING_KEY` and/or `SHARING_KEY` from your configuration
  - recreate and restart the container with `docker compose up -d`

## Getting Help

You can [log an issue](https://github.com/sdr-enthusiasts/docker-shipfeeder/issues) on the project's GitHub.

I also have a [Discord channel](https://discord.gg/sTf9uYF), feel free to [join](https://discord.gg/sTf9uYF) and converse.

## Acknowledgements

This effort wouldn't exist without much help and advice of the following individuals:

- [JvdE-Github](https://github.com/jvde-github/ais-catcher), who created the excellent `ais-catcher` package which forms the basis of this container
- [Wiedehopf](https://github.com/wiedehopf) without whose advice we'd all still live in the stone age
- [John Norrbin](https://github.com/Johnex) for his ideas, testing, feature requests, more testing, nagging, pushing, prodding, and overall efforts to make this a high quality container and for the USB "hotplug" configuration
- The community at the [SDR-Enthusiasts Discord Server](https://discord.gg/sTf9uYF) for helping out, testing, asking questions, and generally driving to make this a better productn
- [Pete](https://pliw.co.uk/ais) who provided access and major help testing new features

## License

Copyright (C) 2022-2025, Ramon F. Kolb (kx1t)

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details. You should have received a copy of the GNU General Public License along with this program. If not, see <https://www.gnu.org/licenses/>.
