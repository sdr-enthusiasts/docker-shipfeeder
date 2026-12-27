# Adding an AIS aggregator

This guide explains how to add a built-in AIS aggregator integration to Shipfeeder. A
complete integration includes the feeder snippet, web configuration metadata,
documentation, examples, and tests. Do not implement an integration from guesses:
verify every service-specific fact from authoritative documentation or ask the
maintainer for it.

## Integration rules

1. Prefer transports in this order: **HTTP/HTTPS**, assigned per-station **UDP**,
   then **TCP**. If an aggregator supports more than one method, the snippet must
   activate only one method, using that order. An assigned UDP method takes
   precedence over a shared UDP method; a shared UDP method takes precedence over
   TCP.
2. For HTTP/HTTPS, use `"response":false` and an interval of at least 30 seconds.
   Set `"gzip":true` only after verifying that the endpoint accepts gzip. Use the
   output format required by the service.
3. Credentials and station identifiers must be supplied by the service. Shipfeeder
   must not implement login, token acquisition, token refresh, or other account
   workflows. Never commit, log, or paste real credentials.
4. Use the existing AIS-catcher helpers and the existing feeder style. Do not add a
   central hostname table or modify the loader for a normal integration.
5. Use one consistently named uppercase variable prefix throughout the snippet,
   README, Compose examples, `.env` examples, metadata, and tests. Add only
   variables the integration actually needs.

## Required facts: ask before coding

The implementing AI must collect and verify these facts before editing files:

| Topic | Required answer |
| --- | --- |
| Service identity | Display name, public website, registration/dashboard URL |
| Feed methods | HTTP/HTTPS, assigned UDP, shared UDP, TCP, or a verified combination |
| Endpoint | Exact URL, hostname, port, path, protocol, and expected AIS-catcher format |
| Station identity | Whether a station ID, callsign, email, or other identifier is required |
| Credential | Whether a feeder key/token/password is required, optional, or not used |
| Credential placement | Exact verified location: HTTP Basic `userpwd`, query parameter, URL userinfo, JSON field, or another helper-supported form |
| Port allocation | Whether the service assigns a per-station port or provides a shared port |
| Host override | Whether users may override the UDP/TCP/HTTP host and what variable controls it |
| HTTP options | Whether gzip is supported and the required interval, response, protocol, or format fields |
| Documentation | Authoritative URLs supporting every endpoint, credential, and transport claim |

When a feeder key is involved, explicitly ask which of these applies:

- **Required key:** the service will not accept a feed without it.
- **Optional key:** the service accepts a feed without it, or another transport
  works without it. Mark the web field `required:false`.
- **Alternative key:** the key enables one method while another method uses a
  station ID or port. Document the precedence and make the key optional in the
  web metadata when the no-key method is valid.
- **No key:** do not invent a credential variable.

Ask one focused question at a time when facts are missing. Present choices when
there is a decision, and do not begin implementation until the maintainer has
selected or verified the applicable choice. If the service facts cannot be
verified, report a blocker instead of inventing an endpoint or authentication
scheme.

## Feeder snippet

Create `rootfs/feeders/<name>.feeder`. The image copies every `*.feeder` file to
`/feeders/`, and the loader sources the snippets automatically.

At the top of the snippet:

```bash
FEEDER_WEBSITE='Example AIS'
FEEDER_LINK='https://example.com/'
FEEDER_HTML_HOST='ingest.example.com'
FEEDER_METADATA_HOSTS="$FEEDER_HTML_HOST"
```

Use `FEEDER_HTML_HOST`, `FEEDER_UDP_HOST`, and `FEEDER_TCP_HOST` for the
transport-specific destinations. If two transports use the same host, assign the
second variable from the first. Use `FEEDER_HTML_URL` when a complete URL is
reused. `FEEDER_METADATA_HOSTS` is only for labeling generic feeds; it never
enables a feed. Include only unique service hostnames, not shared hostnames or
IP addresses belonging to another aggregator.

Use the existing helpers:

```bash
# HTTP/HTTPS with verified Basic authentication:
if [[ -n "$EXAMPLEAIS_STATION_ID" && -n "$EXAMPLEAIS_FEEDER_KEY" ]]; then
    add_http_feed "https://${FEEDER_HTML_HOST}/ais" \
        "\"userpwd\":$(jstr "${EXAMPLEAIS_STATION_ID}:${EXAMPLEAIS_FEEDER_KEY}"),\"gzip\":true,\"interval\":30,\"response\":false"
elif [[ -n "$EXAMPLEAIS_UDP_PORT" ]]; then
    add_udp_feed "${FEEDER_UDP_HOST}:${EXAMPLEAIS_UDP_PORT}"
elif [[ -n "$EXAMPLEAIS_TCP_PORT" ]]; then
    add_tcp_feed "${FEEDER_TCP_HOST}:${EXAMPLEAIS_TCP_PORT}"
fi
```

Use `jstr` for every variable inserted into JSON. Do not assume that Basic
authentication, a query parameter, URL userinfo, or a JSON field is correct:
verify the service's actual requirement and implement only the supported form.
Use `chk_enabled "$PREFIX_SHAREDATA"` for an explicit shared-feed opt-in. Guard
every method so incomplete configuration adds no feed.

## Web configuration metadata

<!-- The trailing space inside the two code spans below is deliberate: it is
     part of the comment prefix the parser looks for. MD038 flags a space at
     the edge of a code span, so it is disabled for this paragraph. -->
<!-- markdownlint-disable MD038 -->

Add exactly one single-line comment beginning `# WEB_CONFIG: ` and one
beginning `# WEB_CONFIG_ENABLED: `, including the space after each colon.
Replace all fictional values with verified service details:

<!-- markdownlint-enable MD038 -->

```bash
# WEB_CONFIG: {"name":"Example AIS","url":"https://example.com/register","instructions":"Register and enter your station ID and feeder key.","fields":[{"name":"EXAMPLEAIS_STATION_ID","label":"Station ID","required":true},{"name":"EXAMPLEAIS_FEEDER_KEY","label":"Feeder key","required":true}],"enable_var":"","env_vars":["EXAMPLEAIS_STATION_ID","EXAMPLEAIS_FEEDER_KEY"],"alternatives":""}
# WEB_CONFIG_ENABLED: [["EXAMPLEAIS_STATION_ID","EXAMPLEAIS_FEEDER_KEY"]]
```

The `WEB_CONFIG` object must contain these keys:

- `name`: non-empty display name.
- `url`: an HTTP/HTTPS registration or service URL, or `""`.
- `instructions`: concise setup instructions.
- `fields`: objects containing `name`, `label`, and boolean `required`.
  Names must be unique and included in `env_vars`. A field is `required` only
  when it is required for the selected web method; optional keys and alternate
  no-key methods must be represented as `required:false`.
- `enable_var`: the opt-in variable controlled when enabled, or `""`.
- `env_vars`: every variable belonging to the aggregator, including alternate
  ports, hosts, aliases, credentials, and opt-ins.
- `alternatives`: concise legacy/alternate-method information. The web page does
  not display this text; keep it accurate for maintainers and API consumers.

For a field with a fixed set of values, add `"type":"select"` and an `options`
array. Each option has a non-empty `value` passed to the feeder and a non-empty
display `label`. For example:

```json
{"name":"EXAMPLEAIS_FORMAT","label":"Format","required":true,"type":"select","options":[{"value":"beast","label":"Beast"},{"value":"raw1090","label":"Raw 1090"}]}
```

Use the feeder's accepted values, and include the variable in `env_vars` and the
appropriate `WEB_CONFIG_ENABLED` methods. The API rejects invalid submitted
choices for an enabled feeder without blocking valid changes to other feeders.
Fields without `type` and `options` are text inputs.

For a preferred shared feed controlled by `PREFIX_SHAREDATA`, set `enable_var`
to that variable and include it in `env_vars` and `WEB_CONFIG_ENABLED`. The
page's Enabled/Disabled radio buttons control sharing; do not add a duplicate
true/false field. If shared feeding is only an alternative to the preferred web
method, it may instead be configured through Docker environment variables, with
`enable_var` empty. Document that alternative accurately. A `SHAREDATA` variable
listed only in `env_vars` is not itself a dropdown or an editable web control.

Optionally add `env_only` as an array of names from `env_vars` for settings that
must not be edited on the web page. These names cannot be web fields or
`enable_var`; Docker values are still snapshotted and restored at runtime.

`WEB_CONFIG_ENABLED` is a non-empty JSON array of non-empty arrays. Each inner
array is one complete environment method; all conditions in that array must be
satisfied. String conditions require a non-empty value, except `_SHAREDATA`
variables and `enable_var`, which require `true`, `1`, `on`, `yes`, or `enabled`
(case-insensitive). For a host override handled by `configure_feeder_host`, use
`{"host_port":"EXAMPLEAIS_UDP_HOST"}` so a host without a port does not count as
complete. Include legacy aliases and real combinations, but omit optional values
that cannot enable feeding by themselves.

`ADSB_CONNECTOR` is a special legacy comma-separated value: it is complete only
with a supported format, host, and valid port, and only when no individual
`ADSB_CONNECTOR_*` settings are present. The web page displays its parsed values.

A complete environment feeding method automatically enables a feeder; an
incomplete set of environment values does not. Saved web values do not enable a
feeder without an enabled state. Explicitly saved enabled/disabled state takes
precedence. Non-empty environment values override saved values and make the
feeder's web fields read-only, so those values must be edited in Docker. Every
successful full save records effective aggregator environment values and
enabled/disabled states, even when nothing changed. Disabling suppresses the
built-in feed without deleting saved values, and the disabled state is preserved.
An `env_only` value remains hidden from the form but is included in the snapshot
and applied at runtime after Docker variables are removed. A partial failure must
be corrected before removing the affected Docker variables. Saved aggregator
configuration does not cover unrelated SDR or global settings. The saved
`/data/aggregators.json` can contain credentials; protect the persistent `/data`
volume and its backups.

## Documentation and examples

Update all of these consistently:

1. Add the service to the aggregator table in [`README.md`](README.md), including
   variables, endpoint, transport, registration, setup, format, authentication,
   and transport precedence.
2. Update the embedded Compose and `.env` examples near the beginning of
   `README.md`.
3. Add the same variables to
   [`config-examples/docker-compose.yml.sample`](config-examples/docker-compose.yml.sample)
   and [`config-examples/.env.sample`](config-examples/.env.sample).
4. Use empty values or obvious placeholders only. Never use real keys or tokens.

## Tests

Add a focused test under `tests/` or extend the closest existing test. Cover:

- disabled, incomplete, and valid configurations;
- HTTP JSON escaping for quotes and backslashes in credentials;
- exact URL, authentication, format, filters, gzip, interval, and response fields;
- assigned UDP, shared UDP, TCP, host overrides, and invalid ports as applicable;
- HTTP > UDP > TCP precedence, with exactly one active method;
- web metadata discovery and generic-host lookup, including explicit metadata
  overrides;
- environment precedence and optional-key behavior.

Tests must stub DNS and helpers as needed. They must not require live services,
live DNS, or real credentials. Existing examples include
[`tests/test-aisseastats.sh`](tests/test-aisseastats.sh),
[`tests/test-feeder-loading.sh`](tests/test-feeder-loading.sh), and
[`tests/test-network-feeds.sh`](tests/test-network-feeds.sh).

Run focused tests plus relevant existing checks:

```bash
for feeder in rootfs/feeders/*.feeder; do bash -n "$feeder"; done
bash tests/test-feeder-loading.sh
bash tests/test-network-feeds.sh
# Run the new or changed test here.
```

Report skipped tests and lack of live verification honestly. Review the diff for
secrets, unrelated changes, and inconsistent variable names.

## Copy-paste prompt for Claude or Copilot

Paste the following prompt into an AI coding agent after filling in the service
facts. The agent must ask questions and present choices before coding when any
fact is missing or ambiguous.

```text
You are implementing a new built-in AIS aggregator for the Shipfeeder container.

First read ADDING-AGGREGATORS.md completely, then inspect the existing feeder
snippets, README tables, Compose examples, and focused tests. Follow the
repository's Bash, JSON, naming, metadata, testing, and documentation style.
Respect existing uncommitted changes and do not revert unrelated work.

Work conversationally in phases:

1. Verify the service facts below from the supplied authoritative documentation.
2. Ask me focused questions, one at a time, for every missing or ambiguous fact.
   Present explicit choices rather than guessing. Before coding, confirm:
   - the display name, prefix, registration URL, and public website;
   - the available transports and the exact endpoint for each;
   - whether HTTP, assigned UDP, shared UDP, or TCP is preferred;
   - whether a station ID, callsign, email, port, or other identifier is needed;
   - whether a feeder key is required, optional, an alternative to a no-key
     method, or not used;
   - if a key is used, whether it is passed as HTTP Basic `userpwd`, a query
     parameter, URL userinfo, a JSON field, or another verified supported form;
   - whether the service assigns a per-station port or provides a shared port;
   - host overrides, aliases, gzip support, interval, response behavior, and
     required AIS-catcher output format.
3. If a required fact cannot be verified, stop and report the blocker. Do not
   invent URLs, ports, authentication, formats, credentials, or service behavior.
4. Implement only after the facts are confirmed.

Implementation requirements:

- Add rootfs/feeders/<name>.feeder with FEEDER_WEBSITE, FEEDER_LINK,
  transport-specific FEEDER_*_HOST variables, and FEEDER_METADATA_HOSTS.
- Add exactly one valid WEB_CONFIG line and one valid WEB_CONFIG_ENABLED line.
- Use only the required consistently named uppercase environment variables.
- Use existing add_http_feed, add_udp_feed, add_tcp_feed, add_mqtt_feed,
  configure_feeder_host, chk_enabled, and jstr helpers as appropriate.
- Escape every variable inserted into JSON with jstr.
- Never implement login, token retrieval, refresh, or credential discovery.
- Never commit or print real credentials.
- Ensure incomplete configuration adds no feed.
- If multiple HTTP/UDP/TCP methods are configured, activate exactly one using
  HTTP > UDP > TCP precedence. Prefer assigned UDP over shared UDP, and shared
  UDP over TCP. Document the choice in metadata and instructions.
- Mark a web key field required:false whenever a valid no-key method exists.
- Update README.md, both Compose/.env samples, and focused tests.

Validation requirements:

- Run bash -n on every feeder snippet.
- Run the focused test and relevant existing feeder, metadata, and network tests.
- Test disabled, partial, valid, escaped-credential, metadata, host-override,
  invalid-port, and transport-precedence cases as applicable.
- Do not depend on live DNS, external services, or real credentials.
- Review the diff for secrets and unrelated edits.
- Report any test or live-verification limitation honestly.

Service facts to verify:

Service name: <name>
Unique uppercase variable prefix: <PREFIX>
Public website and registration URLs: <URLs>
Authoritative documentation: <URLs>
Verified ingest endpoints and transports: <details>
Station identifier requirements: <details>
Feeder key/token requirements: required / optional / alternative / none
How the key is passed to the service: Basic userpwd / query / URL userinfo / JSON field / other
How users obtain the key, station ID, or assigned UDP port: <details>
Shared-feed opt-in, if any: <details>
Host overrides and aliases: <details>
Expected AIS-catcher format and options: <details>
Does HTTP accept gzip? <yes/no/unknown>
Interval and response requirements: <details>
Other service-specific requirements: <details>

Do not create a pull request or claim one was created unless I explicitly ask
for it and the repository credentials and permissions permit it.
```
