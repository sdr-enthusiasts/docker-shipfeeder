# Adding an AIS aggregator

This guide is for AIS aggregator operators and contributors who want to add a built-in feed to Shipfeeder. Please open a pull request (PR) with the integration, documentation, and tests described below.

## Feed requirements

1. Prefer **HTTP/HTTPS**, especially HTTPS for credentials. If HTTP is unavailable, prefer a **personal UDP port** assigned to each station. Use a **generic shared UDP port** only when neither of the first two is available. The order of preference is HTTP >> personal UDP port >> generic UDP port.
2. For HTTP, configure AIS-catcher with `"gzip":true` if the server supports gzip, `"response":false`, and `"interval":30` or greater, in seconds. Do not copy shorter intervals from older integrations. Confirm the endpoint accepts AIS-catcher's output format and compression before submitting.
3. HTTP feeds may use a station ID and feeder key. Provide these directly to the user through your service's registration or dashboard, and explain how to obtain them. The user supplies them as Docker Compose environment variables. Support only the credentials actually required by your service.
4. Do not require Shipfeeder to implement token acquisition, refresh, login flows, or other complicated credential retrieval schemes. Your service must provide any required station ID and feeder key for the user to enter. Do not hard-code or commit real credentials, or print them in logs or PRs.
5. Document the ingest endpoint, transport, required data format and authentication, the registration URL, and whether gzip is supported. Prefer a single transport; if multiple options are supported, avoid silently sending duplicate feeds and explain which takes precedence.

## Environment variable names

Use a unique, uppercase aggregator prefix with no spaces or punctuation, followed by a descriptive uppercase suffix. For a fictional Example AIS service, use `EXAMPLEAIS_STATION_ID` for its station identifier, `EXAMPLEAIS_FEEDER_KEY` for its secret, and `EXAMPLEAIS_UDP_PORT` for an assigned UDP port. For an optional opt-in to a shared UDP endpoint, follow the existing `<PREFIX>_SHAREDATA` convention and use `chk_enabled`. Only add variables the integration needs. Be consistent across code, documentation, tests, and samples; do not introduce new names for existing settings.

## Implementation

1. Add a Bash snippet named `rootfs/feeders/<name>.feeder`, following the existing files in [`rootfs/feeders/`](rootfs/feeders/). The image copies it to `/feeders/<name>.feeder`, and AIS-catcher sources every `*.feeder` file at startup. No central script or hostname table edit is needed. The snippets run in the main script's shell, so use the existing helpers instead of adding a separate client or constructing command-line arguments.
   Add exactly one single-line `# WEB_CONFIG: ` comment containing a JSON object so the web configuration service can discover the aggregator. For the fictional example below:

   ```bash
   # WEB_CONFIG: {"name":"Example AIS","url":"https://example.com/register","instructions":"Register and enter your station ID and feeder key.","fields":[{"name":"EXAMPLEAIS_STATION_ID","label":"Station ID","required":true},{"name":"EXAMPLEAIS_FEEDER_KEY","label":"Feeder key","required":true}],"enable_var":"","env_vars":["EXAMPLEAIS_STATION_ID","EXAMPLEAIS_FEEDER_KEY"],"alternatives":""}
   # WEB_CONFIG_ENABLED: [["EXAMPLEAIS_STATION_ID","EXAMPLEAIS_FEEDER_KEY"]]
   ```

   The object must contain exactly these properties:

   - `name`: non-empty display name; `url`: registration or service URL using HTTP/HTTPS, or an empty string; `instructions`: setup text.
   - `fields`: array of objects with exactly `name` (environment variable), `label` (display text), and `required` (JSON boolean). Field names must be unique and included in `env_vars`. The `required` flags describe the preferred web method, even when alternate environment methods exist.
   - `enable_var`: the opt-in environment variable controlled when enabled, or an empty string if none; a non-empty value must be in `env_vars`.
   - `env_vars`: list of all environment variables belonging to this aggregator, including alternate ports, hosts, and opt-ins, even if they are not editable fields. Names must be unique uppercase environment variable names.
   - `alternatives`: text describing alternate configuration and precedence, or an empty string.

   Add exactly one single-line `# WEB_CONFIG_ENABLED: ` comment containing a non-empty JSON array of non-empty arrays. Each inner array is one complete environment feeding method: all its conditions must be satisfied, and any one method enables the aggregator by default. String conditions name variables in `env_vars` and require non-empty environment values. Variables ending in `_SHAREDATA` and the `enable_var` require a true value (`true`, `1`, `on`, `yes`, or `enabled`, case-insensitive). To describe a host override that supplies its own port via `configure_feeder_host`, use an object such as `{"host_port":"EXAMPLEAIS_UDP_HOST"}`; a bare hostname does not satisfy it. List every actual alternative, including legacy aliases and combinations of aliases, and omit optional settings that cannot enable feeding by themselves. The API exposes these rules as `env_enabled`.

   Automatic enablement uses environment values only, not saved web values; an explicitly saved enabled or disabled state always takes precedence. For enabled aggregators, non-empty environment values take precedence over saved values and make the aggregator's web fields read-only; `enable_var` is set to true when enabled. Disabling suppresses the listed variables for that feeder without deleting saved values. Keep shared settings outside `env_vars` and mention them in `instructions` or `alternatives`. Add the comments to the new snippet, replace the fictional details with verified ones, and test discovery and configuration along with the feed itself.
2. At the top of the snippet, set `FEEDER_WEBSITE` to the friendly service name and `FEEDER_LINK` to its public website. Use `FEEDER_UDP_HOST`, `FEEDER_TCP_HOST`, and `FEEDER_HTML_HOST` for the UDP, TCP, and HTTP/HTTPS destinations that the service actually uses. Reuse them in the feed logic; when two transports share a host, assign the second variable from the first. Use `FEEDER_HTML_URL` if a complete HTTP/HTTPS URL needs to be reused. The loader resets these variables before sourcing each snippet.

   Set `FEEDER_METADATA_HOSTS` to a space-separated list of unique hostnames associated with the service, reusing the transport variables where appropriate. This list **does not enable or send any feeds**: the loader uses it only to look up the friendly name and website when a user configures a generic feed to one of those hosts. It applies even when the built-in feed is disabled, and can include additional aliases. Do not list a shared hostname or IP address that belongs to another aggregator; leave the list empty if there is no unique hostname. The active snippet's name and link supply defaults for its own feed helpers, while explicit helper arguments override them. Unknown generic destinations fall back to their hostname and an inferred link.
3. Guard the feed logic so no output is added until all required inputs are present. For HTTP, call `add_http_feed URL EXTRA_JSON`; use `jstr` for every variable inserted into JSON, including credentials. Add `"id"` for a station ID if the endpoint expects that field, or `"userpwd"` for HTTP Basic authentication if the endpoint expects it. Do not assume one authentication scheme works for every service. The following fictional snippet uses Basic authentication with both values:

   ```bash
   # FEEDER_WEBSITE: Friendly service name shown in connection metadata.
   # FEEDER_LINK: Public service website shown in connection metadata.
   # FEEDER_HTML_HOST: Default HTTP/HTTPS ingest host.
   # FEEDER_METADATA_HOSTS: Hosts used only to label generic feeds; no feed is enabled.
   FEEDER_WEBSITE='Example AIS'
   FEEDER_LINK='https://example.com/'
   FEEDER_HTML_HOST='ingest.example.com'
   FEEDER_METADATA_HOSTS="$FEEDER_HTML_HOST"

   if [[ -n "$EXAMPLEAIS_STATION_ID" && -n "$EXAMPLEAIS_FEEDER_KEY" ]]; then
       add_http_feed "https://${FEEDER_HTML_HOST}/ais" "\"userpwd\":$(jstr "${EXAMPLEAIS_STATION_ID}:${EXAMPLEAIS_FEEDER_KEY}"),\"gzip\":true,\"interval\":30,\"response\":false"
   fi
   ```

   Replace the fictional URL, website, prefix, and authentication fields with verified service details. Omit `gzip` if unsupported. `add_http_feed` handles DNS checking, output filters, and connection metadata. See the Pelyr and MastChain blocks for existing HTTP examples.
4. For an assigned UDP port, use `add_udp_feed "${FEEDER_UDP_HOST}:${EXAMPLEAIS_UDP_PORT}"` only when the port is set, with the verified hostname and any required AIS-catcher output fields. For a generic port, add it only on an explicit `chk_enabled "$EXAMPLEAIS_SHAREDATA"` opt-in. The helper validates the port and handles DNS, filters, and metadata. See AIS Friends and AIS Commons for the established patterns. If supporting both HTTP and UDP, explicitly choose precedence or warn about duplicate feeds, as appropriate, and document the behavior.
5. In [`README.md`](README.md), add the service to the table under **Feeding AIS Aggregator Services** / **Easy sharing with other services**. Include variables, endpoint, transport, registration and setup instructions, required format, and transport precedence. Also update both embedded Compose and `.env` examples near the beginning of the README.
6. Add the same variables to [`config-examples/docker-compose.yml.sample`](config-examples/docker-compose.yml.sample), in the `shipfeeder` service's `environment` section, and to [`config-examples/.env.sample`](config-examples/.env.sample). Use empty values or obvious placeholders, never real keys. Ensure variable names and example values match the README and code.
7. Add a focused shell test under [`tests/`](tests/) or extend an appropriate existing test. [`tests/test-aisseastats.sh`](tests/test-aisseastats.sh) demonstrates sourcing the real connector, stubbing DNS/metadata, and checking generated JSON with `jq`; [`tests/test-feeder-loading.sh`](tests/test-feeder-loading.sh) tests the loader and real metadata lookup. Test disabled and partially configured cases, a valid feed, JSON escaping of quotes and backslashes in credentials, and the URL, authentication, transport options, metadata, and filters. Test the new hostname lookup with a generic feed and verify explicit metadata overrides. For UDP, test the assigned or shared port and invalid ports as appropriate. Test transport precedence or duplicate warnings when applicable. Do not make unit tests depend on live DNS, an external service, or real credentials.

## Verify and submit

Run the new or changed test and the existing relevant tests. For example:

```bash
bash -n rootfs/etc/s6-overlay/scripts/aiscatcher
for feeder in rootfs/feeders/*.feeder; do bash -n "$feeder"; done
bash tests/test-feeder-loading.sh
bash tests/test-aisseastats.sh
bash tests/test-network-feeds.sh
```

These tests require Bash and `jq`; run any additional tests relevant to your changes. Add a test invocation for your new test. Where feasible, verify the feed against a real test station without exposing its credentials; otherwise state that live verification was not performed. Check the README and sample variables for consistency, review the diff for secrets, and open a PR describing the service, registration URL, endpoint, chosen transport, authentication and format, and tests performed. Report any test or live-verification limitations honestly.

## Prompt for Claude or Copilot

Open your AI coding assistant in a checkout of this repository, fill in the facts below, and paste the entire block. Supply service documentation or source links for the assistant to verify. Do not paste real credentials into the prompt, repository, logs, or PR.

```text
Implement and submit built-in Shipfeeder support for the AIS aggregator described below.
First read ADDING-AGGREGATORS.md and follow its requirements and the repository's existing conventions.

Service name: <name>
Unique uppercase variable prefix: <PREFIX>
Public service and station registration URLs: <URLs>
Verified ingest endpoint(s) and transport(s): <URLs or hosts and ports>
HTTP authentication and where each credential is placed: <details, or not applicable>
How a user obtains a station ID, feeder key, or personal UDP port: <details>
Expected AIS-Catcher output format and any required options: <details>
Does the HTTP endpoint accept gzip? <yes/no/unknown>
Authoritative integration documentation: <URLs>
Any other service-specific requirements: <details>

Prefer HTTP/HTTPS over a per-station UDP port, and a per-station UDP port over a shared UDP port. For HTTP set gzip true when supported, response false, and an interval of at least 30 seconds. Credentials must be supplied by the service to its users and entered via Docker Compose environment variables; do not implement token retrieval, login, refresh, or other complex credential flows. Never use or commit real credentials. Do not invent missing endpoints, formats, or authentication details; ask me for missing facts or report a blocker.

Add a new rootfs/feeders/<name>.feeder Bash snippet with FEEDER_WEBSITE, FEEDER_LINK, transport-specific FEEDER_UDP_HOST, FEEDER_TCP_HOST or FEEDER_HTML_HOST as needed, and FEEDER_METADATA_HOSTS, following the guide. The metadata host list only labels generic feeds and does not enable feeding; omit shared hostnames and IPs from it. Reuse the transport hosts in feed endpoints and the metadata list, and rely on the helper's metadata defaults unless an override is required. The loader sources the snippet automatically; do not edit the central script or hostname lookup for a normal integration. Use the existing AIS-catcher feed helpers and JSON escaping. Test the real metadata lookup for generic feeds and explicit metadata overrides. Add only the required consistently named <PREFIX>_STATION_ID, <PREFIX>_FEEDER_KEY, <PREFIX>_UDP_PORT, or <PREFIX>_SHAREDATA variables as appropriate. Ensure the feed is disabled without required inputs, and avoid duplicate feeds when multiple transports are configured. Update the aggregator table and embedded examples in README.md, config-examples/docker-compose.yml.sample, and config-examples/.env.sample. Add focused automated tests for configuration, disabled/partial inputs, JSON escaping, and transport behavior, following existing tests.

Run the focused tests, relevant existing tests, and bash syntax checks; fix failures caused by your changes. Report any tests or live verification you could not perform. Review the diff for secrets and unrelated changes. Then create a branch, commit only the integration changes, push it, and create a GitHub pull request describing the integration, registration and transport details, and test results. Respect existing uncommitted changes. If authentication, permissions, missing information, or another blocker prevents creating the PR, explain exactly what remains and do not claim it was created.
```
