import http.client
import importlib.machinery
import importlib.util
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from http.server import ThreadingHTTPServer
from unittest import mock
from urllib.parse import urljoin, urlsplit


SCRIPT = Path(__file__).resolve().parents[1] / "rootfs/usr/local/bin/aggregator-config"
STATIC = Path(__file__).resolve().parents[1] / "rootfs/usr/share/shipfeeder"
FEEDERS = Path(__file__).resolve().parents[1] / "rootfs/feeders"
loader = importlib.machinery.SourceFileLoader("aggregator_config", str(SCRIPT))
spec = importlib.util.spec_from_loader(loader.name, loader)
server = importlib.util.module_from_spec(spec)
loader.exec_module(server)


def metadata(name="Zebra"):
    return {"name": name, "url": "https://example.com/", "instructions": "Enter credentials", "fields": [{"name": "TEST_KEY", "label": "Key", "required": True}, {"name": "TEST_OPTIONAL", "label": "Optional", "required": False}], "enable_var": "TEST_ENABLE", "env_vars": ["TEST_KEY", "TEST_OPTIONAL", "TEST_ENABLE", "TEST_ALT"], "env_enabled": [["TEST_KEY"], ["TEST_ENABLE"], ["TEST_ALT"]], "alternatives": "TEST_ALT"}


class PageLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        attribute = {"a": "href", "link": "href", "script": "src"}.get(tag)
        attributes = dict(attrs)
        if attribute in attributes:
            self.urls.append(attributes[attribute])


class AggregatorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.feeders = self.root / "feeders"
        self.feeders.mkdir()
        self.state = self.root / "data" / "aggregators.json"
        self.snippet("zebra", metadata())
        self.restart = mock.Mock()
        self.environ = {}
        self.store = server.ConfigStore(self.feeders, self.state, self.environ, self.restart)

    def snippet(self, name, data):
        data = data.copy()
        enabled = data.pop("env_enabled")
        (self.feeders / (name + ".feeder")).write_text("# WEB_CONFIG: " + json.dumps(data) + "\n# WEB_CONFIG_ENABLED: " + json.dumps(enabled) + "\n", encoding="utf-8")

    def post(self, enabled=True, values=None):
        return {"feeders": {"zebra": {"enabled": enabled, "values": values or {}}}}

    def test_discovery_sorted_and_invalid_metadata(self):
        self.snippet("alpha", metadata("Alpha"))
        (self.feeders / "legacy.feeder").write_text("# no metadata\n")
        self.assertEqual(list(server.discover_feeders(self.feeders)), ["alpha", "zebra"])
        with (self.feeders / "alpha.feeder").open("a") as snippet:
            snippet.write("# WEB_CONFIG: {}\n")
        with self.assertRaises(ValueError):
            server.discover_feeders(self.feeders)

    def test_environment_precedence_preset_and_retention(self):
        self.store.save(self.post(False, {"TEST_KEY": "saved", "TEST_ALT": "saved alternative"}))
        self.environ.update(TEST_KEY="environment", TEST_OPTIONAL="optional", TEST_ALT="", UNRELATED="ignored")
        view = self.store.get_config()["feeders"][0]
        self.assertTrue(view["preset"])
        self.assertEqual(view["preset_vars"], ["TEST_KEY", "TEST_OPTIONAL"])
        self.assertFalse(view["enabled"])
        self.assertEqual(view["values"]["TEST_KEY"], "environment")
        self.assertEqual(view["values"]["TEST_ALT"], "saved alternative")
        self.store.save(self.post(False, {"TEST_KEY": "environment", "TEST_OPTIONAL": "optional"}))
        self.assertEqual(json.loads(self.state.read_text())["feeders"]["zebra"]["values"], {"TEST_KEY": "saved", "TEST_ALT": "saved alternative"})
        self.environ.clear()
        view = self.store.get_config()["feeders"][0]
        self.assertEqual(view["values"]["TEST_KEY"], "saved")
        self.assertEqual(view["preset_vars"], [])
        self.assertFalse(view["preset"])

    def test_configuration_includes_container_version(self):
        self.assertIn("version", self.store.get_config())
        self.assertTrue(self.store.get_config()["version"])

    def test_adsb_legacy_environment_display_and_enablement(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        self.environ["ADSB_CONNECTOR"] = 'beast,readsb,30005,Roof ADS-B'
        view = next(item for item in store.get_config()["feeders"] if item["id"] == "adsbconnector")
        self.assertTrue(view["enabled"])
        self.assertTrue(view["preset"])
        for key, value in {"ADSB_CONNECTOR_FORMAT": "beast", "ADSB_CONNECTOR_HOST": "readsb", "ADSB_CONNECTOR_PORT": "30005", "ADSB_CONNECTOR_DESCRIPTION": "Roof ADS-B"}.items():
            self.assertEqual(view["values"][key], value)
        self.assertEqual(store.save({"feeders": {"adsbconnector": {"enabled": False, "values": {}}}}), {"rejected": [], "applied": 1})
        self.assertEqual(store.save({"feeders": {"adsbconnector": {"enabled": True, "values": {}}}}), {"rejected": [], "applied": 1})
        self.environ["ADSB_CONNECTOR_FORMAT"] = "raw1090"
        view = next(item for item in store.get_config()["feeders"] if item["id"] == "adsbconnector")
        self.assertEqual(view["values"]["ADSB_CONNECTOR_FORMAT"], "raw1090")
        self.assertNotIn("ADSB_CONNECTOR_HOST", view["values"])
        self.assertFalse(server.method_configured(store.feeders["adsbconnector"], self.environ))
        del self.environ["ADSB_CONNECTOR_FORMAT"]
        for value in ("beast,readsb", "beast,readsb,0", "beast,readsb,65536", "bad,readsb,30005"):
            self.environ["ADSB_CONNECTOR"] = value
            self.assertFalse(server.method_configured(store.feeders["adsbconnector"], self.environ), value)

    def test_env_only_metadata_validation(self):
        data = metadata()
        data["env_only"] = ["TEST_ALT"]
        self.assertTrue(server.valid_metadata(data))
        for invalid in (None, "TEST_ALT", ["UNKNOWN"], ["TEST_ALT", "TEST_ALT"], [1], ["TEST_KEY"], ["TEST_ENABLE"]):
            with self.subTest(invalid=invalid):
                data["env_only"] = invalid
                self.assertFalse(server.valid_metadata(data))
        data["env_only"] = ["TEST_ALT"]
        self.snippet("zebra", data)
        self.assertEqual(server.discover_feeders(self.feeders)["zebra"]["env_only"], ["TEST_ALT"])

    def test_vesseltracker_env_only_ignores_saved_host_and_preserves_environment(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        host = "VESSELTRACKER_UDP_HOST"
        port = "VESSELTRACKER_UDP_PORT"
        self.state.parent.mkdir(parents=True)
        self.state.write_text(json.dumps({"feeders": {"vesseltracker": {"enabled": True, "values": {host: "legacy.example:9876", port: "1234"}}}}))

        def view():
            return next(feeder for feeder in store.get_config()["feeders"] if feeder["id"] == "vesseltracker")

        feeder = view()
        self.assertEqual(feeder["env_only"], [host])
        self.assertEqual(feeder["fields"], [{"name": port, "label": "UDP port", "required": True}])
        self.assertIn("aisstaging.vesseltracker.com", feeder["instructions"])
        self.assertNotIn(host, feeder["values"])
        self.assertEqual(feeder["values"][port], "1234")
        with self.assertRaises(ValueError):
            store.save({"feeders": {"vesseltracker": {"enabled": True, "values": {host: "injected.example"}}}})
        self.assertEqual(store.save({"feeders": {"vesseltracker": {"enabled": True, "values": {port: "1234"}}}}), {"rejected": [], "applied": 1})
        self.assertNotIn(host, store.read_state()["feeders"]["vesseltracker"]["values"])

        self.state.write_text(json.dumps({"feeders": {"vesseltracker": {"enabled": False, "values": {host: "legacy.example:9876"}}}}))
        self.assertEqual(store.save({"feeders": {"vesseltracker": {"enabled": True, "values": {}}}})["rejected"][0]["missing"], ["UDP port"])
        self.state.unlink()
        self.environ[host] = "override.example:4567"
        feeder = view()
        self.assertTrue(feeder["enabled"])
        self.assertTrue(feeder["preset"])
        self.assertIn(host, feeder["preset_vars"])
        self.assertEqual(feeder["values"][host], "override.example:4567")
        self.assertEqual(store.save({"feeders": {"vesseltracker": {"enabled": True, "values": {}}}}), {"rejected": [], "applied": 1})

    def test_preset_values_are_locked_on_enable_and_disable(self):
        original = {"TEST_KEY": "saved", "TEST_OPTIONAL": "saved optional"}
        for variable in metadata()["env_vars"]:
            for enabled in (False, True):
                with self.subTest(variable=variable, enabled=enabled):
                    self.environ.clear()
                    self.store.save(self.post(False, original))
                    self.environ[variable] = "false"
                    self.assertEqual(self.store.save(self.post(enabled, {"TEST_KEY": "attacker", "TEST_OPTIONAL": "injected"})), {"rejected": [], "applied": 1})
                    entry = json.loads(self.state.read_text())["feeders"]["zebra"]
                    self.assertEqual(entry, {"enabled": enabled, "values": original})

    def test_whitespace_credentials_are_missing_without_overriding_environment(self):
        self.environ["TEST_KEY"] = " "
        self.assertTrue(self.store.get_config()["feeders"][0]["enabled"])
        for value in (" ", "\t\n"):
            with self.subTest(value=value):
                self.environ.clear()
                self.assertEqual(self.store.save(self.post(values={"TEST_KEY": value}))["rejected"][0]["missing"], ["Key"])
                self.store.save(self.post(False, {"TEST_KEY": "saved"}))
                self.environ["TEST_KEY"] = value
                self.assertEqual(self.store.save(self.post(values={"TEST_KEY": "attacker"}))["rejected"][0]["missing"], ["Key"])
                self.assertEqual(self.store.read_state()["feeders"]["zebra"]["values"]["TEST_KEY"], "saved")
                self.assertEqual(self.store.get_config()["feeders"][0]["values"]["TEST_KEY"], value)

    def test_whitespace_environment_does_not_use_skipped_saved_alternative(self):
        self.store.save(self.post(False, {"TEST_ALT": "saved alternative"}))
        self.environ.update(TEST_KEY=" ")
        result = self.store.save(self.post())
        self.assertEqual(result["rejected"][0]["missing"], ["Key"])

    def test_partial_environment_uses_retained_values_not_submitted_values(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        payload = lambda values: {"feeders": {"pelyr": {"enabled": True, "values": values}}}
        original = {"PELYR_STATION_ID": "saved-id", "PELYR_FEEDER_KEY": "saved-key"}
        self.environ["PELYR_FEEDER_KEY"] = "environment-key"
        self.assertEqual(store.save(payload(original))["rejected"][0]["missing"], ["Station ID"])
        self.assertEqual(store.save({"feeders": {"pelyr": {"enabled": False, "values": original}}}), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["pelyr"]["values"], {})
        self.environ.clear()
        self.assertEqual(store.save(payload(original)), {"rejected": [], "applied": 1})
        self.environ["PELYR_FEEDER_KEY"] = "environment-key"
        self.assertEqual(store.save(payload({"PELYR_STATION_ID": "injected-id"})), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["pelyr"]["values"], original)
        view = next(feeder for feeder in store.get_config()["feeders"] if feeder["id"] == "pelyr")
        self.assertEqual(view["values"]["PELYR_STATION_ID"], "saved-id")
        self.assertEqual(view["values"]["PELYR_FEEDER_KEY"], "environment-key")

    def test_disabling_with_empty_values_preserves_credentials(self):
        original = {"TEST_KEY": "saved", "TEST_OPTIONAL": "saved optional"}
        self.store.save(self.post(True, original))
        self.store.save(self.post(False, {"TEST_KEY": "", "TEST_OPTIONAL": ""}))
        self.assertEqual(json.loads(self.state.read_text())["feeders"]["zebra"], {"enabled": False, "values": original})
        self.store.save(self.post(True))
        self.assertEqual(json.loads(self.state.read_text())["feeders"]["zebra"]["values"], original)
        result = self.store.save(self.post(True, {"TEST_KEY": ""}))
        self.assertEqual(result, {"rejected": [{"id": "zebra", "name": "Zebra", "missing": ["Key"]}], "applied": 0})
        self.assertEqual(json.loads(self.state.read_text())["feeders"]["zebra"]["values"]["TEST_KEY"], "saved")

    def test_derived_enabled(self):
        self.assertFalse(self.store.get_config()["feeders"][0]["enabled"])
        self.environ["TEST_OPTIONAL"] = "optional"
        self.assertFalse(self.store.get_config()["feeders"][0]["enabled"])
        self.environ.clear()
        self.environ["TEST_ENABLE"] = "false"
        view = self.store.get_config()["feeders"][0]
        self.assertTrue(view["preset"])
        self.assertFalse(view["enabled"])
        self.environ["TEST_ENABLE"] = "true"
        self.assertTrue(self.store.get_config()["feeders"][0]["enabled"])

    def test_real_metadata_activation(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)

        def enabled(feeder_id, **environment):
            self.environ.clear()
            self.environ.update(environment)
            return next(feeder["enabled"] for feeder in store.get_config()["feeders"] if feeder["id"] == feeder_id)

        for feeder_id, metadata in store.feeders.items():
            with self.subTest(feeder=feeder_id, case="empty"):
                self.assertFalse(enabled(feeder_id))
            for alternative in metadata["env_enabled"]:
                environment = {condition if isinstance(condition, str) else condition["host_port"]: "beast,readsb,30005" if condition == "ADSB_CONNECTOR" else "true" if isinstance(condition, str) and (condition.endswith("_SHAREDATA") or condition == metadata["enable_var"]) else "host.example:1234" if isinstance(condition, dict) else "value" for condition in alternative}
                with self.subTest(feeder=feeder_id, alternative=alternative):
                    self.assertTrue(enabled(feeder_id, **environment))
                for condition in alternative:
                    if isinstance(condition, dict):
                        with self.subTest(feeder=feeder_id, host_only=condition):
                            self.assertFalse(enabled(feeder_id, **{condition["host_port"]: "host.example"}))

        for feeder_id, environment in (
            ("pelyr", {"PELYR_STATION_ID": "station"}),
            ("pelyr", {"PELYR_FEEDER_KEY": "key"}),
            ("aisseastats", {"AISSEASTATS_URL": "https://example.com"}),
            ("openwaters", {"OPENWATERS_UDP_PORT": "1234"}),
            ("shipxplorer", {"SHARING_KEY": "key"}),
            ("shipxplorer", {"SX_SERIAL_NUMBER": "serial"}),
            ("shipxplorer", {"SXFEEDER_EXTRA_OPTIONS": "--option"}),
        ):
            with self.subTest(feeder=feeder_id, environment=environment):
                self.assertFalse(enabled(feeder_id, **environment))
        self.assertTrue(enabled("pelyr", PELYR_STATION_ID="station", PELYR_FEEDER_KEY="key"))
        self.assertTrue(enabled("myshiptracking", MYSHIPTRACKER_UDP_PORT="1234"))
        for key in ("SHARING_KEY", "SX_SHARING_KEY", "SHIPXPLORER_SHARING_KEY"):
            for serial in ("SERIAL_NUMBER", "SX_SERIAL_NUMBER", "SHIPXPLORER_SERIAL_NUMBER"):
                with self.subTest(key=key, serial=serial):
                    self.assertTrue(enabled("shipxplorer", **{key: "key", serial: "serial"}))

        for feeder_id, metadata in store.feeders.items():
            share_vars = {condition for alternative in metadata["env_enabled"] for condition in alternative if isinstance(condition, str) and condition.endswith("_SHAREDATA")}
            for variable in share_vars:
                for value in ("false", "0", "off", "no", "disabled", ""):
                    with self.subTest(feeder=feeder_id, variable=variable, value=value):
                        self.assertFalse(enabled(feeder_id, **{variable: value}))
                for value in ("true", "1", "on", "yes", "enabled", "TrUe"):
                    with self.subTest(feeder=feeder_id, variable=variable, value=value):
                        self.assertTrue(enabled(feeder_id, **{variable: value}))

    def test_real_feeder_activation_matches_snippet_guards(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        expected = {
            "adsbitalia": [["ADSBITALIA_STATION_ID"]],
            "adsbconnector": [["ADSB_CONNECTOR_HOST", "ADSB_CONNECTOR_PORT", "ADSB_CONNECTOR_FORMAT"], ["ADSB_CONNECTOR"]],
            "airframes": [["AIRFRAMES_STATION_ID"]],
            "aiscatcher": [["AISCATCHER_FEEDER_KEY"], ["AISCATCHER_SHAREDATA"]],
            "aiscommons": [["AISCOMMONS_UDP_PORT"], ["AISCOMMONS_SHAREDATA"]],
            "aisfriends": [["AISFRIENDS_UDP_PORT"], ["AISFRIENDS_TCP_PORT"]],
            "aishub": [["AISHUB_UDP_PORT"], ["AISHUB_TCP_PORT"]],
            "aisseastats": [["AISSEASTATS_FEEDER_KEY"]],
            "aistrail": [["AISTRAIL_FEEDER_KEY"], ["AISTRAIL_UDP_PORT"]],
            "aisvesseltracker": [["AISVESSELTRACKER_UDP_PORT"]],
            "aprsfi": [["APRSFI_STATION_ID", "APRSFI_FEEDER_KEY"]],
            "arksignal": [["ARKSIGNAL_FEEDER_KEY"]],
            "boatbeacon": [["BOATBEACON_SHAREDATA"], ["BOATBEACON_UDP_PORT"], ["BOATBEACON_TCP_PORT"]],
            "gangway": [["GANGWAY_FEEDER_KEY"], ["GANGWAY_UDP_PORT"]],
            "hpradar": [["HPRADAR_UDP_PORT"], ["HPRADAR_TCP_PORT"]],
            "marinetraffic": [["MARINETRAFFIC_UDP_PORT"], ["MARINETRAFFIC_TCP_PORT"]],
            "mastchain": [["MASTCHAIN_STATION_ID", "MASTCHAIN_FEEDER_KEY"]],
            "myshiptracking": [["MYSHIPTRACKING_UDP_PORT"], ["MYSHIPTRACKER_UDP_PORT"], ["MYSHIPTRACKING_TCP_PORT"]],
            "openwaters": [["OPENWATERS_SHAREDATA"], ["OPENWATERS_FEEDER_KEY"]],
            "pelyr": [["PELYR_STATION_ID", "PELYR_FEEDER_KEY"], ["PELYR_UDP_PORT"]],
            "radarvirtuel": [["RADARVIRTUEL_STATION_ID"], ["RADARVIRTUEL_FEEDER_KEY"]],
            "sannetwork": [["SANNETWORK_TCP_PORT"]],
            "sdrmap": [["SDRMAP_STATION_ID", "SDRMAP_PASSWORD"]],
            "shipfinder": [["SHIPFINDER_SHAREDATA"], ["SHIPFINDER_UDP_PORT"], ["SHIPFINDER_TCP_PORT"]],
            "shippingexplorer": [["SHIPPINGEXPLORER_UDP_PORT"], ["SHIPPINGEXPLORER_TCP_PORT"]],
            "shipxplorer": [[key, serial] for key in ("SHARING_KEY", "SX_SHARING_KEY", "SHIPXPLORER_SHARING_KEY") for serial in ("SERIAL_NUMBER", "SX_SERIAL_NUMBER", "SHIPXPLORER_SERIAL_NUMBER")] + [["SHIPXPLORER_UDP_PORT"]],
            "skydex": [["SKYDEX_FEEDER_KEY"]],
            "telltale": [["TELLTALE_UDP_PORT"]],
            "ulsterradar": [["ULSTERRADAR_STATION_ID", "ULSTERRADAR_FEEDER_KEY"]],
            "vesselfinder": [["VESSELFINDER_UDP_PORT"], ["VESSELFINDER_TCP_PORT"]],
            "vesseltracker": [["VESSELTRACKER_UDP_PORT"], ["VESSELTRACKER_TCP_PORT"]],
        }
        self.assertEqual(set(store.feeders), set(expected))
        for feeder_id, alternatives in expected.items():
            metadata = store.feeders[feeder_id]
            plain = [alternative for alternative in metadata["env_enabled"] if all(isinstance(condition, str) for condition in alternative)]
            self.assertCountEqual(plain, alternatives, feeder_id)
            expected_hosts = {variable.removesuffix("_PORT") + "_HOST" for alternative in alternatives for variable in alternative if variable.endswith(("_UDP_PORT", "_TCP_PORT"))}
            if feeder_id == "gangway":
                expected_hosts.discard("GANGWAY_UDP_HOST")
            expected_hosts &= set(metadata["env_vars"])
            host_conditions = [condition["host_port"] for alternative in metadata["env_enabled"] for condition in alternative if isinstance(condition, dict)]
            self.assertCountEqual(host_conditions, expected_hosts, feeder_id)

        for feeder_id, variable in (
            ("aiscatcher", "AISCATCHER_FEEDER_KEY"),
            ("aistrail", "AISTRAIL_FEEDER_KEY"),
            ("gangway", "GANGWAY_FEEDER_KEY"),
            ("pelyr", "PELYR_FEEDER_KEY"),
        ):
            field = next(field for field in store.feeders[feeder_id]["fields"] if field["name"] == variable)
            self.assertFalse(field["required"], feeder_id)

        adsb_fields = {field["name"]: field for field in store.feeders["adsbconnector"]["fields"]}
        self.assertEqual(adsb_fields["ADSB_CONNECTOR_FORMAT"]["type"], "select")
        self.assertEqual([option["value"] for option in adsb_fields["ADSB_CONNECTOR_FORMAT"]["options"]], ["beast", "raw1090"])

    def test_enabled_state_overrides_environment_and_saved_values_do_not_complete_it(self):
        self.store.save(self.post(False, {"TEST_KEY": "saved"}))
        self.environ["TEST_KEY"] = "environment"
        self.assertFalse(self.store.get_config()["feeders"][0]["enabled"])
        self.store.save(self.post(True))
        self.environ.clear()
        self.assertTrue(self.store.get_config()["feeders"][0]["enabled"])
        with mock.patch.object(self.store, "read_state", return_value={"feeders": {"zebra": {"values": {"TEST_KEY": "saved"}}}}):
            self.assertFalse(self.store.get_config()["feeders"][0]["enabled"])

    def test_activation_metadata_validation(self):
        for invalid in (None, [], [[]], ["TEST_KEY"], [["UNKNOWN"]], [[{}]], [[{"host_port": "UNKNOWN"}]], [[{"host_port": 1}]], [[{"host_port": "TEST_ALT", "extra": "x"}]]):
            data = metadata()
            data["env_enabled"] = invalid
            with self.subTest(invalid=invalid):
                self.assertFalse(server.valid_metadata(data))
        self.snippet("zebra", metadata())
        with (self.feeders / "zebra.feeder").open("a") as snippet:
            snippet.write('# WEB_CONFIG_ENABLED: [["TEST_KEY"]]\n')
        with self.assertRaises(ValueError):
            server.discover_feeders(self.feeders)

    def test_http_reports_only_complete_environment_as_enabled(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(store, STATIC))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        connection = http.client.HTTPConnection(*httpd.server_address)
        self.addCleanup(connection.close)

        def view():
            connection.request("GET", "/api/config")
            response = connection.getresponse()
            self.assertEqual(response.status, 200)
            return next(feeder for feeder in json.loads(response.read())["feeders"] if feeder["id"] == "pelyr")

        store.save({"feeders": {"pelyr": {"enabled": False, "values": {"PELYR_FEEDER_KEY": "saved"}}}})
        self.assertEqual(view()["preset_vars"], [])
        self.environ.update(PELYR_UDP_PORT="1234", PELYR_UDP_HOST="")
        preset_view = view()
        self.assertEqual(preset_view["preset_vars"], ["PELYR_UDP_PORT"])
        self.assertEqual(preset_view["values"]["PELYR_UDP_PORT"], "1234")
        self.assertEqual(preset_view["values"]["PELYR_FEEDER_KEY"], "saved")
        self.environ.clear()
        self.state.unlink()
        self.environ.update(PELYR_STATION_ID="station", PELYR_UDP_HOST="example.org")
        self.assertFalse(view()["enabled"])
        self.environ["PELYR_FEEDER_KEY"] = "key"
        self.assertTrue(view()["enabled"])
        store.save({"feeders": {"pelyr": {"enabled": False, "values": {}}}})
        self.assertFalse(view()["enabled"])

    def test_default_restart_command(self):
        with mock.patch.object(server.subprocess, "run") as run:
            server.ConfigStore.restart_aiscatcher()
        self.assertEqual(run.call_args_list, [
            mock.call(["s6-svc", "-t", "/run/service/" + service], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
            for service in ("aiscatcher", "sxfeeder")
        ])
        with mock.patch.object(server.subprocess, "run", side_effect=[OSError("failed"), None]) as run:
            with self.assertRaises(OSError):
                server.ConfigStore.restart_aiscatcher()
            self.assertEqual(run.call_count, 2)

    def test_validation(self):
        invalid = [None, {}, {"feeders": []}, self.post(values={"UNKNOWN": "secret"}), self.post(values={"TEST_KEY": "x" * (server.MAX_VALUE + 1)}), self.post(values={"TEST_KEY": 3}), {"feeders": {"zebra": {"enabled": 1, "values": {}}}}, {"feeders": {"missing": {"enabled": True, "values": {}}}}, {"feeders": {}, "extra": 1}]
        for payload in invalid:
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                self.store.save(payload)
        self.assertFalse(self.state.exists())
        self.restart.assert_not_called()

    def test_atomic_write_mode_and_restart_failure(self):
        with mock.patch.object(server.os, "replace", wraps=os.replace) as replace:
            self.store.save(self.post(values={"TEST_KEY": "secret"}))
            self.assertEqual(replace.call_count, 1)
            self.assertEqual(Path(replace.call_args.args[0]).parent, self.state.parent)
        self.assertEqual(self.state.stat().st_mode & 0o777, 0o600)
        self.restart.assert_called_once_with()
        self.restart.side_effect = subprocess.CalledProcessError(1, "s6-svc")
        with self.assertRaises(server.RestartError):
            self.store.save(self.post(False))
        self.assertEqual(json.loads(self.state.read_text())["feeders"]["zebra"], {"enabled": False, "values": {"TEST_KEY": "secret"}})

    def test_failed_replace_preserves_state(self):
        self.store.save(self.post(values={"TEST_KEY": "old"}))
        with mock.patch.object(server.os, "replace", side_effect=OSError("failed")):
            with self.assertRaises(OSError):
                self.store.save(self.post(values={"TEST_KEY": "new"}))
        self.assertEqual(json.loads(self.state.read_text())["feeders"]["zebra"]["values"]["TEST_KEY"], "old")
        self.assertEqual(list(self.state.parent.glob(".aggregators-*")), [])
        self.restart.assert_called_once()

    def test_proxy_prefix_resolution(self):
        page = PageLinks()
        page.feed((STATIC / "index.html").read_text(encoding="utf-8"))
        script = (STATIC / "app.js").read_text(encoding="utf-8")
        fetches = re.findall(r"\bfetch\(\s*(['\"])(.*?)\1", script)
        self.assertEqual(len(fetches), len(re.findall(r"\bfetch\s*\(", script)))
        self.assertEqual(len(fetches), 2)
        self.assertCountEqual(page.urls, ["style.css", "app.js", "./", "https://github.com/sdr-enthusiasts/docker-shipfeeder"])

        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.store, STATIC))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        connection = http.client.HTTPConnection(*httpd.server_address)
        self.addCleanup(connection.close)

        for prefix in ("/", "/prefix/", "/nested/prefix/"):
            for entry in ("", "index.html"):
                base = "http://example.test" + prefix + entry
                for target in page.urls + [url for _, url in fetches]:
                    with self.subTest(base=base, target=target):
                        parsed = urlsplit(target)
                        if parsed.scheme or parsed.netloc:
                            continue
                        self.assertFalse(parsed.scheme or parsed.netloc or target.startswith("/"))
                        resolved = urlsplit(urljoin(base, target))
                        self.assertTrue(resolved.path.startswith(prefix))
                        upstream_path = resolved.path[len(prefix) - 1:]
                        connection.request("GET", upstream_path)
                        response = connection.getresponse()
                        response.read()
                        self.assertEqual(response.status, 200)
                api_path = urlsplit(urljoin(base, fetches[1][1])).path[len(prefix) - 1:]
                connection.request("POST", api_path, json.dumps(self.post()), {"Content-Type": "application/json"})
                response = connection.getresponse()
                response.read()
                self.assertEqual(response.status, 200)

    def test_http_validation_and_static_paths(self):
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.store, self.root))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        connection = http.client.HTTPConnection(*httpd.server_address)
        self.addCleanup(connection.close)

        def request(method, path, body=None, headers=None):
            connection.request(method, path, body, headers or {})
            response = connection.getresponse()
            data = response.read()
            return response.status, json.loads(data)

        self.assertEqual(request("GET", "/api/config")[0], 200)
        self.assertEqual(request("GET", "/api/config", headers={"Origin": "http://evil.example"})[0], 403)
        self.assertEqual(request("GET", "/../aggregators.json")[0], 404)
        self.assertEqual(request("GET", "/%2e%2e/aggregators.json")[0], 404)
        body = json.dumps(self.post(values={"TEST_KEY": "secret"}))
        self.assertEqual(request("POST", "/api/config", body, {"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(request("POST", "/api/config", body, {"Content-Type": "application/json", "Origin": "http://evil.example"})[0], 403)
        self.assertEqual(request("POST", "/api/config", '{"feeders":{},"feeders":{}}', {"Content-Type": "application/json"})[0], 400)
        self.assertEqual(request("POST", "/api/config", body, {"Content-Type": "application/json", "Origin": "http://%s:%s" % httpd.server_address})[0], 200)
        self.restart.side_effect = subprocess.CalledProcessError(1, "s6-svc")
        status, result = request("POST", "/api/config", body, {"Content-Type": "application/json"})
        self.assertEqual(status, 500)
        self.assertEqual(result["error"], "Configuration saved, but a feeder service restart failed")

    def test_incomplete_post_times_out(self):
        with mock.patch.object(server, "REQUEST_TIMEOUT", 0.1, create=True):
            httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.store, self.root))
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                with socket.create_connection(httpd.server_address, timeout=1) as connection:
                    connection.sendall(b"POST /api/config HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{")
                    self.assertIn(b" 408 ", connection.recv(4096))
                self.assertFalse(self.state.exists())
                self.restart.assert_not_called()
            finally:
                httpd.shutdown()
                httpd.server_close()
                thread.join()

    def test_concurrent_posts_preserve_independent_updates(self):
        self.store.feeders["alpha"] = metadata("Alpha")
        restart_started = threading.Event()
        release_restart = threading.Event()
        second_started = threading.Event()
        calls = []

        def restart():
            calls.append(True)
            if len(calls) == 1:
                restart_started.set()
                if not release_restart.wait(3):
                    raise OSError("Timed out waiting for test")

        self.store.restart = restart
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.store, self.root))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()

        def post(feeder_id, value, started=None):
            connection = http.client.HTTPConnection(*httpd.server_address, timeout=5)
            try:
                if started:
                    started.set()
                body = json.dumps({"feeders": {feeder_id: {"enabled": True, "values": {"TEST_KEY": value}}}})
                connection.request("POST", "/api/config", body, {"Content-Type": "application/json"})
                response = connection.getresponse()
                response.read()
                return response.status
            finally:
                connection.close()

        try:
            with ThreadPoolExecutor(max_workers=2) as executor:
                first = executor.submit(post, "zebra", "one")
                try:
                    self.assertTrue(restart_started.wait(3))
                    second = executor.submit(post, "alpha", "two", second_started)
                    self.assertTrue(second_started.wait(3))
                finally:
                    release_restart.set()
                self.assertEqual(first.result(), 200)
                self.assertEqual(second.result(), 200)
            saved = json.loads(self.state.read_text())["feeders"]
            self.assertEqual(saved["zebra"]["values"]["TEST_KEY"], "one")
            self.assertEqual(saved["alpha"]["values"]["TEST_KEY"], "two")
            self.assertEqual(len(calls), 2)
        finally:
            release_restart.set()
            httpd.shutdown()
            httpd.server_close()
            thread.join()

    def test_post_framing_csrf_and_proxy_host(self):
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.store, self.root))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        body = json.dumps(self.post(values={"TEST_KEY": "secret"})).encode()

        def request(headers, data=body):
            connection = http.client.HTTPConnection(*httpd.server_address, timeout=3)
            try:
                connection.putrequest("POST", "/api/config", skip_host=True)
                for name, value in headers:
                    connection.putheader(name, value)
                connection.endheaders(data)
                response = connection.getresponse()
                response.read()
                return response.status
            finally:
                connection.close()

        base = [("Host", "public.example"), ("Content-Type", "application/json")]
        length = [("Content-Length", str(len(body)))]
        for headers, expected in (
            (base, 400),
            (base + length + length, 400),
            (base + length + [("Transfer-Encoding", "chunked")], 400),
            (base + length + [("Transfer-Encoding", ""), ("Transfer-Encoding", "chunked")], 400),
            (base + length + [("Content-Type", "text/plain")], 415),
            (base + [("Content-Length", str(server.MAX_BODY + 1))], 413),
            (base + length + [("Origin", "null")], 403),
            (base + length + [("Origin", "https://evil.example")], 403),
            (base + length + [("Origin", "https://evil.example"), ("X-Forwarded-Host", "evil.example")], 403),
            (base + length + [("Origin", "https://public.example"), ("Origin", "https://public.example")], 403),
        ):
            with self.subTest(headers=headers):
                self.assertEqual(request(headers), expected)
        self.assertFalse(self.state.exists())
        self.restart.assert_not_called()
        self.assertEqual(request(base + length + [("Origin", "https://public.example")]), 200)
        self.environ["TEST_KEY"] = "environment"
        attempted = json.dumps(self.post(False, {"TEST_KEY": "replacement", "TEST_OPTIONAL": "injected"})).encode()
        self.assertEqual(request(base + [("Content-Length", str(len(attempted))), ("Origin", "https://public.example")], attempted), 200)
        saved = json.loads(self.state.read_text())["feeders"]["zebra"]
        self.assertEqual(saved, {"enabled": False, "values": {"TEST_KEY": "secret"}})

    def test_partial_save_preserves_rejected_enabled_entry(self):
        self.store.feeders["alpha"] = metadata("Alpha")
        self.store.save(self.post(values={"TEST_KEY": "old"}))
        self.restart.reset_mock()
        payload = {"feeders": {"zebra": {"enabled": True, "values": {"TEST_KEY": ""}}, "alpha": {"enabled": True, "values": {"TEST_KEY": "new"}}}}
        with mock.patch.object(server.os, "replace", wraps=os.replace) as replace:
            result = self.store.save(payload)
        self.assertEqual(result, {"rejected": [{"id": "zebra", "name": "Zebra", "missing": ["Key"]}], "applied": 1})
        self.assertEqual(replace.call_count, 1)
        self.assertEqual(json.loads(self.state.read_text())["feeders"], {"zebra": {"enabled": True, "values": {"TEST_KEY": "old"}}, "alpha": {"enabled": True, "values": {"TEST_KEY": "new"}}})
        self.restart.assert_called_once()

    def test_all_rejected_no_write_or_restart_and_disable_allowed(self):
        result = self.store.save(self.post())
        self.assertEqual(result, {"rejected": [{"id": "zebra", "name": "Zebra", "missing": ["Key"]}], "applied": 0})
        self.assertFalse(self.state.exists())
        self.restart.assert_not_called()
        self.assertEqual(self.store.save(self.post(False)), {"rejected": [], "applied": 1})
        self.assertFalse(json.loads(self.state.read_text())["feeders"]["zebra"]["enabled"])

    def test_disabling_previously_invalid_entry(self):
        invalid = {"enabled": True, "values": {"TEST_OPTIONAL": "kept"}}
        self.store.write_state({"feeders": {"zebra": invalid}})
        self.assertEqual(self.store.save(self.post())["applied"], 0)
        self.assertEqual(self.store.read_state()["feeders"]["zebra"], invalid)
        self.assertEqual(self.store.save(self.post(False)), {"rejected": [], "applied": 1})
        self.assertEqual(self.store.read_state()["feeders"]["zebra"], {"enabled": False, "values": {"TEST_OPTIONAL": "kept"}})

    def test_invalid_payload_does_not_partially_save(self):
        self.store.feeders["alpha"] = metadata("Alpha")
        payload = {"feeders": {"alpha": {"enabled": True, "values": {"TEST_KEY": "valid"}}, "zebra": {"enabled": True, "values": {"UNKNOWN": "invalid"}}}}
        with self.assertRaises(ValueError):
            self.store.save(payload)
        self.assertFalse(self.state.exists())
        self.restart.assert_not_called()

    def test_select_values_validate_per_feeder_and_allow_disabling(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        values = {"ADSB_CONNECTOR_HOST": "localhost", "ADSB_CONNECTOR_PORT": "30005", "ADSB_CONNECTOR_FORMAT": "beast"}
        store.save({"feeders": {"adsbconnector": {"enabled": True, "values": values}}})
        payload = {"feeders": {
            "adsbconnector": {"enabled": True, "values": {**values, "ADSB_CONNECTOR_FORMAT": "invalid"}},
            "boatbeacon": {"enabled": True, "values": {}},
        }}
        result = store.save(payload)
        self.assertEqual(result["applied"], 1)
        self.assertEqual(result["rejected"][0]["id"], "adsbconnector")
        self.assertIn("ADSB source format (invalid selection)", result["rejected"][0]["missing"])
        self.assertEqual(store.read_state()["feeders"]["adsbconnector"]["values"], values)
        self.assertTrue(store.read_state()["feeders"]["boatbeacon"]["enabled"])
        payload["feeders"]["adsbconnector"]["enabled"] = False
        del payload["feeders"]["boatbeacon"]
        self.assertEqual(store.save(payload), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["adsbconnector"], {"enabled": False, "values": values})
        values["ADSB_CONNECTOR_FORMAT"] = "raw1090"
        self.assertEqual(store.save({"feeders": {"adsbconnector": {"enabled": True, "values": values}}}), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["adsbconnector"]["values"], values)

    def test_real_credentials_and_environment_alternatives(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)

        def save(feeder_id, values=None):
            return store.save({"feeders": {feeder_id: {"enabled": True, "values": values or {}}}})

        self.assertEqual(save("pelyr", {"PELYR_STATION_ID": "id"})["rejected"][0]["missing"], ["Feeder key"])
        self.assertEqual(save("aistrail")["rejected"][0]["missing"], ["Station key"])
        self.assertEqual(save("aiscatcher")["rejected"][0]["missing"], ["Sharing key"])
        self.assertEqual(save("boatbeacon"), {"rejected": [], "applied": 1})
        self.environ["PELYR_FEEDER_KEY"] = "docker-key"
        self.assertEqual(save("pelyr", {"PELYR_STATION_ID": "id", "PELYR_FEEDER_KEY": "ignored"})["rejected"][0]["missing"], ["Station ID"])
        self.environ.clear()
        self.assertEqual(store.save({"feeders": {"pelyr": {"enabled": False, "values": {"PELYR_STATION_ID": "id"}}}}), {"rejected": [], "applied": 1})
        self.environ["PELYR_FEEDER_KEY"] = "docker-key"
        self.assertEqual(save("pelyr", {"PELYR_STATION_ID": "id", "PELYR_FEEDER_KEY": "ignored"}), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["pelyr"]["values"], {"PELYR_STATION_ID": "id"})
        self.environ.clear()
        self.environ["PELYR_UDP_PORT"] = "1234"
        self.assertEqual(save("pelyr", {"PELYR_STATION_ID": "ignored"}), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["pelyr"]["values"], {"PELYR_STATION_ID": "id"})
        self.environ.clear()
        self.environ["AISCATCHER_SHAREDATA"] = "true"
        self.assertEqual(save("aiscatcher"), {"rejected": [], "applied": 1})

    def test_implicit_enable_does_not_replace_required_credentials(self):
        result = self.store.save(self.post(values={"TEST_ENABLE": "true"}))
        self.assertEqual(result["rejected"][0]["missing"], ["Key"])
        self.assertEqual(result["applied"], 0)
        self.environ["TEST_ENABLE"] = "true"
        self.assertEqual(self.store.save(self.post()), {"rejected": [], "applied": 1})

    def test_shipxplorer_partial_aliases_match_runtime(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        def save(values):
            return store.save({"feeders": {"shipxplorer": {"enabled": True, "values": values}}})

        self.environ["SHARING_KEY"] = "environment-key"
        self.assertEqual(save({})["rejected"][0]["missing"], ["Serial number"])
        self.assertEqual(save({"SHIPXPLORER_SHARING_KEY": "saved-key", "SHIPXPLORER_SERIAL_NUMBER": "saved-serial"})["rejected"][0]["missing"], ["Serial number"])
        self.environ.clear()
        self.assertEqual(save({"SHIPXPLORER_SHARING_KEY": "saved-key", "SHIPXPLORER_SERIAL_NUMBER": "saved-serial"}), {"rejected": [], "applied": 1})
        self.environ["SHARING_KEY"] = "environment-key"
        self.assertEqual(save({"SHIPXPLORER_SERIAL_NUMBER": "injected"}), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["shipxplorer"]["values"]["SHIPXPLORER_SHARING_KEY"], "saved-key")
        self.assertEqual(store.read_state()["feeders"]["shipxplorer"]["values"]["SHIPXPLORER_SERIAL_NUMBER"], "saved-serial")
        self.environ["SERIAL_NUMBER"] = "environment-serial"
        self.assertEqual(save({"SHIPXPLORER_SHARING_KEY": "ignored"}), {"rejected": [], "applied": 1})
        self.assertEqual(store.read_state()["feeders"]["shipxplorer"]["values"]["SHIPXPLORER_SHARING_KEY"], "saved-key")

    def test_host_port_alternative_must_be_complete(self):
        store = server.ConfigStore(FEEDERS, self.state, self.environ, self.restart)
        payload = {"feeders": {"pelyr": {"enabled": True, "values": {}}}}
        self.environ["PELYR_UDP_HOST"] = "host.example"
        self.assertEqual(store.save(payload)["rejected"][0]["missing"], ["Station ID", "Feeder key"])
        self.environ["PELYR_UDP_HOST"] = "host.example:1234"
        self.assertEqual(store.save(payload), {"rejected": [], "applied": 1})

    def test_http_partial_save_response(self):
        self.store.feeders["alpha"] = metadata("Alpha")
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.store, self.root))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        connection = http.client.HTTPConnection(*httpd.server_address)
        self.addCleanup(connection.close)
        body = json.dumps({"feeders": {"zebra": {"enabled": True, "values": {}}, "alpha": {"enabled": False, "values": {}}}})
        connection.request("POST", "/api/config", body, {"Content-Type": "application/json"})
        response = connection.getresponse()
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(response.read()), {"ok": True, "rejected": [{"id": "zebra", "name": "Zebra", "missing": ["Key"]}], "applied": 1})
        self.restart.reset_mock()
        connection.request("POST", "/api/config", json.dumps(self.post()), {"Content-Type": "application/json"})
        response = connection.getresponse()
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(response.read()), {"ok": True, "rejected": [{"id": "zebra", "name": "Zebra", "missing": ["Key"]}], "applied": 0})
        self.restart.assert_not_called()


if __name__ == "__main__":
    unittest.main()