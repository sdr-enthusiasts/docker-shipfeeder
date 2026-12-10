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

1. In [`rootfs/etc/s6-overlay/scripts/aiscatcher`](rootfs/etc/s6-overlay/scripts/aiscatcher), add a clearly labeled service block in the `# Add a number of well-known feeders:` section, alongside the existing aggregator blocks. The script builds AIS-catcher JSON configuration, so use its helpers instead of adding a separate client or constructing command-line arguments.
2. Guard the block so no output is added until all required inputs are present. For HTTP, call `add_http_feed URL EXTRA_JSON DISPLAY_NAME WEBSITE_URL`; use `jstr` for every variable inserted into JSON, including credentials. Add `"id"` for a station ID if the endpoint expects that field, or `"userpwd"` for HTTP Basic authentication if the endpoint expects it. Do not assume one authentication scheme works for every service. The following fictional example uses Basic authentication with both values:

   ```bash
   # Example AIS:
   if [[ -n "$EXAMPLEAIS_STATION_ID" && -n "$EXAMPLEAIS_FEEDER_KEY" ]]; then
       add_http_feed "https://ingest.example.com/ais" "\"userpwd\":$(jstr "${EXAMPLEAIS_STATION_ID}:${EXAMPLEAIS_FEEDER_KEY}"),\"gzip\":true,\"interval\":30,\"response\":false" "Example AIS" "https://example.com/"
   fi
   ```

   Replace the fictional URL, website, prefix, and authentication fields with verified service details. Omit `gzip` if unsupported. `add_http_feed` handles DNS checking, output filters, and connection metadata. See the Pelyr and MastChain blocks for existing HTTP examples.
3. For an assigned UDP port, use `add_udp_feed "host:${EXAMPLEAIS_UDP_PORT}"` only when the port is set, with the verified hostname and any required AIS-catcher output fields. For a generic port, add it only on an explicit `chk_enabled "$EXAMPLEAIS_SHAREDATA"` opt-in. The helper validates the port and handles DNS, filters, and metadata. See AIS Friends and AIS Commons for the established patterns. If supporting both HTTP and UDP, explicitly choose precedence or warn about duplicate feeds, as appropriate, and document the behavior.
    In the same script, add the service's known ingest hostname or hostnames to the `case "${host,,}"` lookup in `connection_metadata()`, with its friendly name and public website, following the existing entries. This supplies friendly metadata for built-in feeds without explicit metadata and for generic feeds targeting those hosts. Explicit helper arguments can supply a name and website for a built-in feed; without an explicit value or lookup entry, the helper falls back to the hostname and an inferred link. Test the real metadata lookup for the new hostnames, including a generic feed and explicit metadata overrides.
4. In [`README.md`](README.md), add the service to the table under **Feeding AIS Aggregator Services** / **Easy sharing with other services**. Include variables, endpoint, transport, registration and setup instructions, required format, and transport precedence. Also update both embedded Compose and `.env` examples near the beginning of the README.
5. Add the same variables to [`config-examples/docker-compose.yml.sample`](config-examples/docker-compose.yml.sample), in the `shipfeeder` service's `environment` section, and to [`config-examples/.env.sample`](config-examples/.env.sample). Use empty values or obvious placeholders, never real keys. Ensure variable names and example values match the README and code.
6. Add a focused shell test under [`tests/`](tests/) or extend an appropriate existing test. [`tests/test-aisseastats.sh`](tests/test-aisseastats.sh) demonstrates extracting the real connector and helper, stubbing DNS/metadata, and checking generated JSON with `jq`. Test disabled and partially configured cases, a valid feed, JSON escaping of quotes and backslashes in credentials, and the URL, authentication, transport options, metadata, and filters. For UDP, test the assigned or shared port and invalid ports as appropriate. Test transport precedence or duplicate warnings when applicable. Do not make unit tests depend on live DNS, an external service, or real credentials.

## Verify and submit

Run the new or changed test and the existing relevant tests. For example:

```bash
bash -n rootfs/etc/s6-overlay/scripts/aiscatcher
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

Use the existing AIS-catcher feed helpers and JSON escaping. Add the service's known ingest hostnames, friendly name, and public website to the connection_metadata hostname lookup; test the real lookup for generic feeds and explicit metadata overrides. Add only the required consistently named <PREFIX>_STATION_ID, <PREFIX>_FEEDER_KEY, <PREFIX>_UDP_PORT, or <PREFIX>_SHAREDATA variables as appropriate. Ensure the feed is disabled without required inputs, and avoid duplicate feeds when multiple transports are configured. Update rootfs/etc/s6-overlay/scripts/aiscatcher, the aggregator table and embedded examples in README.md, config-examples/docker-compose.yml.sample, and config-examples/.env.sample. Add focused automated tests for configuration, disabled/partial inputs, JSON escaping, and transport behavior, following existing tests.

Run the focused tests, relevant existing tests, and bash syntax checks; fix failures caused by your changes. Report any tests or live verification you could not perform. Review the diff for secrets and unrelated changes. Then create a branch, commit only the integration changes, push it, and create a GitHub pull request describing the integration, registration and transport details, and test results. Respect existing uncommitted changes. If authentication, permissions, missing information, or another blocker prevents creating the PR, explain exactly what remains and do not claim it was created.
```
