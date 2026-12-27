/*
Copyright (C) 2022-2026, Ramon F. Kolb (kx1t)

This program is free software: you can redistribute it and/or modify it
under the terms of the GNU General Public License as published by the
Free Software Foundation, either version 3 of the License, or (at your option)
any later version.

This program is distributed in the hope that it will be useful, but
WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

You should have received a copy of the GNU General Public License along with this program.
If not, see <https://www.gnu.org/licenses/>.
*/
"use strict";

const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const staticDir = path.join(__dirname, "../rootfs/usr/share/shipfeeder");

function runBrowser(setup, checks) {
  const html = fs
    .readFileSync(path.join(staticDir, "index.html"), "utf8")
    .replace(
      '<link rel="stylesheet" href="style.css">',
      "<style>" +
        fs
          .readFileSync(path.join(staticDir, "style.css"), "utf8")
          .replace(/^@import.*\n/, "") +
        "</style>",
    )
    .replace('<script src="app.js" defer></script>', "")
    .replace(
      "</body>",
      '<pre id="test-results">PENDING</pre><script>' +
        setup +
        "</script><script>" +
        fs.readFileSync(path.join(staticDir, "app.js"), "utf8") +
        "</script><script>" +
        checks +
        "</script></body>",
    );
  const result = spawnSync(
    process.env.CHROMIUM_PATH || "chromium",
    [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--window-size=375,640",
      "--virtual-time-budget=3000",
      "--dump-dom",
      "data:text/html;base64," + Buffer.from(html).toString("base64"),
    ],
    { encoding: "utf8", timeout: 20000, maxBuffer: 2 * 1024 * 1024 },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const match = result.stdout.match(/<pre id="test-results">([^<]*)<\/pre>/);
  assert.ok(match, "browser produced test results");
  assert.equal(match[1], "PASS");
}

test("disabled feeders require mandatory values before changing feeding state", () => {
  const setup = `
    const feeder = (id, values, enabled = false, extra = {}) => ({id, name: id, enabled, values,
      fields: [{name: 'KEY', label: 'Key', required: true}], preset: false, ...extra});
    window.fixture = [
      feeder('missing', {}), feeder('running', {KEY: 'saved'}, true),
      feeder('preset', {KEY: 'docker'}, false, {preset: true, preset_vars: ['KEY'], missing_env_vars: []}),
      feeder('preset-unknown', {}, false, {preset: true}),
      feeder('preset-incomplete', {KEY: 'docker'}, false, {preset: true, preset_vars: ['KEY'], missing_env_vars: ['TOKEN', 'STATION']}),
      feeder('preset-running', {}, true, {preset: true, missing_env_vars: ['KEY']}),
      feeder('alternative', {PORT: '1234'}, false, {env_enabled: [['KEY'], ['PORT']]}),
      {id: 'combined', name: 'combined', enabled: false, values: {}, preset: false,
        fields: [{name: 'STATION', label: 'Station', required: true}, {name: 'TOKEN', label: 'Token', required: false}],
        env_enabled: [['STATION', 'TOKEN'], ['PORT']]},
      feeder('hidden', {}, false, {hidden_method_configured: true}),
      {id: 'shared', name: 'shared', enabled: false, values: {}, fields: [], preset: false}
    ];
    window.fetch = async () => ({ok: true, json: async () => ({feeders: structuredClone(window.fixture)})});
  `;
  const checks = `
    (async () => {
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const section = id => document.getElementById('feeder-' + id);
      const radios = id => [...section(id).querySelectorAll('input[type="radio"]')];
      const key = id => section(id).querySelector('[data-variable="KEY"]');
      const input = (id, value) => { key(id).value = value; key(id).dispatchEvent(new Event('input', {bubbles: true})); };
      await load();
      check(radios('missing').every(radio => radio.disabled), 'missing values lock both radio buttons');
      check(section('missing').querySelector('.mode').classList.contains('unavailable'), 'locked controls are greyed out');
      check(!key('missing').disabled, 'required field remains editable');
      const station = section('combined').querySelector('[data-variable="STATION"]');
      const token = section('combined').querySelector('[data-variable="TOKEN"]');
      station.value = 'station'; station.dispatchEvent(new Event('input', {bubbles: true}));
      check(radios('combined').every(radio => radio.disabled), 'a partially complete feeding method remains locked');
      token.value = 'token'; token.dispatchEvent(new Event('input', {bubbles: true}));
      check(radios('combined').every(radio => !radio.disabled), 'a complete feeding method unlocks the selector');
      input('missing', '  ');
      check(radios('missing').every(radio => radio.disabled), 'whitespace does not satisfy mandatory fields');
      input('missing', 'key');
      check(radios('missing').every(radio => !radio.disabled), 'entering values unlocks selector');
      radios('missing')[0].click();
      input('missing', '');
      check(radios('missing').every(radio => !radio.disabled), 'enabled feeder can still be disabled with missing values');
      radios('missing')[1].click();
      check(radios('missing').every(radio => radio.disabled), 'selector locks after disabling incomplete feeder');
      input('running', '');
      check(radios('running').every(radio => !radio.disabled), 'existing enabled feeder can always be disabled');
      radios('running')[1].click();
      check(radios('running').every(radio => radio.disabled), 'disabled incomplete feeder is locked');
      for (const id of ['preset', 'preset-unknown', 'alternative', 'hidden', 'shared']) {
        check(radios(id).every(radio => !radio.disabled), id + ' complete alternative stays available');
      }
      check(!section('preset-unknown').querySelector('.notice').textContent.includes(' is missing'), 'no missing claim without an array');
      check(radios('preset-incomplete').every(radio => radio.disabled), 'Docker-managed incomplete feeder is locked');
      check(key('preset-incomplete').disabled, 'Docker-managed fields remain disabled');
      check(section('preset-incomplete').querySelector('.mode').classList.contains('unavailable'), 'incomplete Docker selector is greyed out');
      const notice = section('preset-incomplete').querySelector('.notice');
      const messages = [...notice.querySelectorAll('li')].map(item => item.textContent);
      check(messages.length === 2 && messages[0] === 'TOKEN is missing - add this variable to your Docker environment to enable this aggregator.' && messages[1] === 'STATION is missing - add this variable to your Docker environment to enable this aggregator.', 'each missing environment variable is listed');
      input('preset-incomplete', 'manipulated');
      radios('preset-incomplete')[0].click();
      check(radios('preset-incomplete').every(radio => radio.disabled) && !radios('preset-incomplete')[0].checked, 'field manipulation and clicks cannot unlock or enable an incomplete preset');
      check(radios('preset-running').every(radio => !radio.disabled), 'enabled incomplete Docker feeder can be disabled');
      radios('preset-running')[1].click();
      check(radios('preset-running').every(radio => radio.disabled) && radios('preset-running')[1].checked, 'disabled incomplete Docker feeder becomes locked');
      radios('preset-running')[0].click();
      check(radios('preset-running')[1].checked, 'locked Docker feeder cannot be re-enabled');
      document.getElementById('discard').click();
      check(radios('missing').every(radio => radio.disabled), 'discard restores selector availability');
      check(radios('preset-running').every(radio => !radio.disabled) && radios('preset-running')[0].checked, 'discard restores enabled Docker feeder');
      window.fixture.find(feeder => feeder.id === 'preset-incomplete').missing_env_vars = ['REPLACEMENT'];
      await load();
      check(section('preset-incomplete').querySelector('.notice').textContent.includes('REPLACEMENT is missing') && !section('preset-incomplete').querySelector('.notice').textContent.includes('TOKEN is missing'), 'reload updates missing environment notice');
      window.fixture.find(feeder => feeder.id === 'preset-incomplete').missing_env_vars = [];
      await load();
      check(radios('preset-incomplete').every(radio => !radio.disabled) && !section('preset-incomplete').querySelector('.notice').textContent.includes(' is missing'), 'reload unlocks complete Docker feeder and clears missing notice');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test("unchanged snapshots require loaded feeders and survive a timed-out save", () => {
  const setup = `
    window.fixture = [
      {id: 'first', name: 'First', enabled: true, fields: [{name: 'KEY', label: 'Key'}], preset: false, values: {KEY: 'saved'}},
      {id: 'preset', name: 'Preset', enabled: false, fields: [{name: 'TOKEN', label: 'Token'}], preset: true, preset_vars: ['TOKEN'], values: {TOKEN: 'environment'}}
    ];
    window.loadMode = 'pending';
    window.posts = [];
    window.fetch = (url, options = {}) => {
      if (options.method === 'POST') {
        window.posts.push(JSON.parse(options.body));
        return new Promise((resolve, reject) => { window.finishPost = resolve; window.failPost = reject; });
      }
      if (window.loadMode === 'pending') return new Promise((resolve, reject) => { window.failInitial = reject; });
      if (window.loadMode === 'empty') return Promise.resolve({ok: true, json: async () => ({feeders: []})});
      return Promise.resolve({ok: true, json: async () => ({feeders: structuredClone(window.fixture)})});
    };
  `;
  const checks = `
    (async () => {
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const wait = () => new Promise(resolve => setTimeout(resolve, 0));
      const save = document.getElementById('save');
      const discard = document.getElementById('discard');
      check(save.disabled, 'save is disabled while initial load is pending');
      save.click(); check(window.posts.length === 0, 'pending load cannot be saved');
      window.failInitial(new Error('Initial load failed')); await wait();
      check(save.disabled && window.posts.length === 0, 'failed initial load cannot be saved');
      window.loadMode = 'empty'; await load();
      check(save.disabled && discard.disabled, 'empty data cannot be saved');
      window.loadMode = 'ready'; await load();
      check(!save.disabled && discard.disabled, 'unchanged loaded configuration can be saved but not discarded');
      save.click();
      check(save.disabled && discard.disabled && document.getElementById('feeders').inert, 'controls are disabled during save');
      check(JSON.stringify(window.posts[0]) === JSON.stringify({feeders: {
        first: {enabled: true, values: {KEY: 'saved'}}, preset: {enabled: false, values: {}}
      }}), 'unchanged save submits every feeder and omits preset values');
      window.failPost(new Error('Request timed out')); await wait();
      check(!save.disabled && discard.disabled && document.querySelector('#feeder-first input[data-variable="KEY"]').value === 'saved', 'timeout retains values and permits retry');
      check(document.getElementById('status-message').textContent === 'Request timed out', 'timeout is reported');
      save.click(); window.finishPost({ok: true, json: async () => ({applied: 1, rejected: [{id: 'first', name: 'First', missing: ['Key']}]})}); await wait();
      check(!save.disabled && discard.disabled && document.getElementById('status-message').textContent.includes('First: Key') && !document.getElementById('status-message').textContent.includes('All aggregator values are stored'), 'unchanged rejection is reported without claiming full success');
      save.click(); window.finishPost({ok: true, json: async () => ({applied: 2, rejected: []})}); await wait();
      check(!save.disabled && discard.disabled && window.posts.length === 3, 'unchanged snapshot can be retried successfully');
      check(document.getElementById('status-message').textContent === 'All aggregator values are stored. You can remove the aggregator environment variables.', 'full success confirms stored values and environment removal');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test("environment presets show preferred fields and additional aliases without changing saved controls", () => {
  const setup = `
    window.fixture = [{
      id: 'pelyr', name: 'Pelyr', url: '', instructions: '', alternatives: '', enabled: true,
      fields: [{name: 'PELYR_STATION_ID', label: 'Station ID', required: true},
        {name: 'PELYR_FEEDER_KEY', label: 'Feeder key', required: true}],
      preset: false, preset_vars: [], values: {PELYR_STATION_ID: 'saved station', PELYR_UDP_PORT: 'saved port'}
    }];
    window.fetch = async (url, options = {}) => {
      if (options.method === 'POST') window.posted = JSON.parse(options.body);
      return {ok: true, json: async () => options.method === 'POST' ? {} : {feeders: window.fixture, version: 'test-version'}};
    };
  `;
  const checks = `
    (async () => {
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const field = (id, name) => document.querySelector('#feeder-' + id + ' input[data-variable="' + name + '"]');
      await load();
      check(document.querySelector('.subtitle').textContent === 'Aggregators defined in the container environment variables take precedence over values defined on this web page.', 'generic precedence subtitle is missing');
      check(!document.querySelector('.alternatives'), 'aggregator alternatives should not be shown');
      check(document.getElementById('version').textContent === 'test-version', 'container version is missing');
      let preferred = field('pelyr', 'PELYR_STATION_ID');
      check(preferred.value === 'saved station' && !preferred.disabled, 'saved preferred field is editable');
      check(preferred.parentElement.textContent.includes('Station ID') && preferred.parentElement.textContent.includes('PELYR_STATION_ID'), 'preferred label includes environment name');
      check(field('pelyr', 'PELYR_UDP_PORT').value === 'saved port' && !field('pelyr', 'PELYR_UDP_PORT').disabled, 'saved-only alternative is editable');

      window.fixture = [
        {...window.fixture[0], preset: true, preset_vars: ['PELYR_STATION_ID', 'PELYR_UDP_PORT'],
          values: {PELYR_STATION_ID: 'environment station', PELYR_FEEDER_KEY: 'saved key', PELYR_UDP_PORT: '1234'}},
        {id: 'shipxplorer', name: 'ShipXplorer', url: '', instructions: '', alternatives: '', enabled: true,
          fields: [{name: 'SHIPXPLORER_SHARING_KEY', label: 'Sharing key', required: true},
            {name: 'SHIPXPLORER_SERIAL_NUMBER', label: 'Serial number', required: true}],
          preset: true, preset_vars: ['SX_SHARING_KEY', 'SERIAL_NUMBER'],
          values: {SX_SHARING_KEY: 'alias key', SERIAL_NUMBER: 'alias serial'}},
        {id: 'vesseltracker', name: 'VesselTracker', url: '', instructions: '', enabled: true,
          fields: [{name: 'VESSELTRACKER_UDP_PORT', label: 'UDP port', required: true}],
          env_only: ['VESSELTRACKER_UDP_HOST'], preset: true,
          preset_vars: ['VESSELTRACKER_UDP_HOST', 'VESSELTRACKER_UDP_PORT'],
          values: {VESSELTRACKER_UDP_HOST: 'custom.example', VESSELTRACKER_UDP_PORT: '1234'}}
      ];
      await load();
      preferred = field('pelyr', 'PELYR_STATION_ID');
      check(document.querySelectorAll('#feeder-pelyr input[data-variable="PELYR_STATION_ID"]').length === 1, 'preferred preset is not duplicated');
      check(preferred.value === 'environment station' && preferred.disabled, 'preferred preset is disabled');
      check(field('pelyr', 'PELYR_FEEDER_KEY').value === 'saved key', 'saved preferred value remains visible');
      for (const [id, name, value] of [['pelyr', 'PELYR_UDP_PORT', '1234'], ['shipxplorer', 'SX_SHARING_KEY', 'alias key'], ['shipxplorer', 'SERIAL_NUMBER', 'alias serial']]) {
        const input = field(id, name);
        check(input && input.disabled && input.value === value && input.parentElement.textContent.includes(name), name + ' preset is visible and disabled');
      }
      check(!field('pelyr', 'PELYR_UDP_HOST'), 'unset alternative is hidden');
      check(!field('vesseltracker', 'VESSELTRACKER_UDP_HOST'), 'environment-only host is hidden');
      check(field('vesseltracker', 'VESSELTRACKER_UDP_PORT').disabled, 'environment port remains read-only');
      document.querySelector('#feeder-pelyr input[type="radio"][value="false"]').click();
      document.getElementById('save').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      check(JSON.stringify(window.posted) === JSON.stringify({feeders: {
        pelyr: {enabled: false, values: {}}, shipxplorer: {enabled: true, values: {}}, vesseltracker: {enabled: true, values: {}}
      }}), 'all feeders save without preset values');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test("migrated environment alternatives remain editable after environment removal", () => {
  const setup = `
    window.environment = true;
    window.saved = {};
    window.posts = [];
    window.makeFeeders = () => [
      {id: 'pelyr', name: 'Pelyr', enabled: true, fields: [{name: 'PELYR_STATION_ID', label: 'Station ID'}],
        env_vars: ['PELYR_STATION_ID', 'PELYR_UDP_PORT'], preset: window.environment,
        preset_vars: window.environment ? ['PELYR_UDP_PORT', 'EXTRA_PRESET'] : [],
        values: window.environment ? {PELYR_UDP_PORT: '1234', EXTRA_PRESET: 'extra'} : window.saved.pelyr || {}},
      {id: 'gangway', name: 'Gangway', enabled: true, fields: [{name: 'GANGWAY_KEY', label: 'Key'}],
        enable_var: 'GANGWAY_ENABLED', env_only: ['GANGWAY_HOST'],
        env_vars: ['GANGWAY_KEY', 'GANGWAY_SHAREDATA', 'GANGWAY_ENABLED', 'GANGWAY_HOST'], preset: window.environment,
        preset_vars: window.environment ? ['GANGWAY_SHAREDATA', 'GANGWAY_ENABLED', 'GANGWAY_HOST'] : [],
        values: window.environment ? {GANGWAY_SHAREDATA: 'yes', GANGWAY_ENABLED: 'true', GANGWAY_HOST: 'example.com'} : window.saved.gangway || {}},
      {id: 'adsbconnector', name: 'ADSB Connector', enabled: true, fields: [{name: 'ADSB_CONNECTOR_HOST', label: 'Host'}],
        env_vars: ['ADSB_CONNECTOR', 'ADSB_CONNECTOR_HOST'], preset: window.environment,
        preset_vars: window.environment ? ['ADSB_CONNECTOR'] : [],
        values: window.environment ? {ADSB_CONNECTOR: 'legacy', ADSB_CONNECTOR_HOST: 'host'} : window.saved.adsbconnector || {}}
    ];
    window.fetch = async (url, options = {}) => {
      if (options.method === 'POST') {
        window.posts.push(JSON.parse(options.body));
        if (window.environment) window.saved = {pelyr: {PELYR_UDP_PORT: '1234'},
          gangway: {GANGWAY_SHAREDATA: 'yes', GANGWAY_ENABLED: 'true', GANGWAY_HOST: 'example.com'},
          adsbconnector: {ADSB_CONNECTOR: 'legacy', ADSB_CONNECTOR_HOST: 'host'}};
        else for (const [id, draft] of Object.entries(window.posts.at(-1).feeders)) window.saved[id] = {...window.saved[id], ...draft.values};
        return {ok: true, json: async () => ({applied: 3, rejected: []})};
      }
      return {ok: true, json: async () => ({feeders: window.makeFeeders()})};
    };
  `;
  const checks = `
    (async () => {
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const wait = () => new Promise(resolve => setTimeout(resolve, 0));
      const field = (id, name) => document.querySelector('#feeder-' + id + ' [data-variable="' + name + '"]');
      await load();
      check(field('pelyr', 'EXTRA_PRESET').disabled, 'arbitrary environment preset remains visible and disabled');
      check(field('gangway', 'GANGWAY_SHAREDATA').tagName === 'SELECT' && field('gangway', 'GANGWAY_SHAREDATA').value === 'true' && field('gangway', 'GANGWAY_SHAREDATA').disabled, 'environment boolean is represented and disabled');
      check(!field('gangway', 'GANGWAY_ENABLED') && !field('gangway', 'GANGWAY_HOST') && !field('adsbconnector', 'ADSB_CONNECTOR'), 'enable, environment-only, and legacy raw variables are hidden');
      document.getElementById('save').click(); await wait();
      check(Object.values(window.posts[0].feeders).every(feeder => Object.keys(feeder.values).length === 0), 'migration snapshot omits disabled environment fields');
      window.environment = false; await load();
      let port = field('pelyr', 'PELYR_UDP_PORT');
      let shared = field('gangway', 'GANGWAY_SHAREDATA');
      check(port && !port.disabled && port.value === '1234', 'migrated port is editable');
      check(shared && !shared.disabled && shared.tagName === 'SELECT' && shared.value === 'true', 'migrated boolean is editable and normalized');
      check(!field('gangway', 'GANGWAY_ENABLED') && !field('gangway', 'GANGWAY_HOST') && !field('adsbconnector', 'ADSB_CONNECTOR'), 'excluded saved variables stay hidden');
      port.value = '5678'; port.dispatchEvent(new Event('input', {bubbles: true}));
      shared.value = 'false'; shared.dispatchEvent(new Event('change', {bubbles: true}));
      check(!document.getElementById('discard').disabled, 'alternative edits create drafts');
      document.getElementById('discard').click();
      port = field('pelyr', 'PELYR_UDP_PORT'); shared = field('gangway', 'GANGWAY_SHAREDATA');
      check(port.value === '1234' && shared.value === 'true', 'discard restores migrated values');
      port.value = '5678'; port.dispatchEvent(new Event('input', {bubbles: true}));
      shared.value = 'false'; shared.dispatchEvent(new Event('change', {bubbles: true}));
      document.getElementById('save').click(); await wait();
      check(window.posts[1].feeders.pelyr.values.PELYR_UDP_PORT === '5678' && window.posts[1].feeders.gangway.values.GANGWAY_SHAREDATA === 'false', 'snapshot includes edited alternatives');
      check(field('pelyr', 'PELYR_UDP_PORT').value === '5678' && field('gangway', 'GANGWAY_SHAREDATA').value === 'false', 'saved alternatives remain editable after reload');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test("partial saves retain rejected fields and enabled drafts until discard", () => {
  const setup = `
    const makeFeeder = (id, name, enabled) => ({id, name, enabled, url: '', instructions: '', alternatives: '',
      fields: [{name: 'KEY', label: 'Key', required: true}, {name: 'TOKEN', label: 'Token', required: true}],
      preset: false, preset_vars: [], values: {KEY: 'old', TOKEN: 'old token'}});
    window.fixture = [makeFeeder('first', 'First', false), makeFeeder('second', 'Second', true), makeFeeder('valid', 'Valid', false)];
    window.urls = [];
    window.fetch = async (url, options = {}) => {
      window.urls.push(url);
      if (options.method === 'POST') {
        window.posted = JSON.parse(options.body);
        if (window.accept) {
          for (const [id, draft] of Object.entries(window.posted.feeders)) {
            const index = window.fixture.findIndex(feeder => feeder.id === id);
            window.fixture[index] = {...window.fixture[index], ...draft};
          }
          return {ok: true, json: async () => ({ok: true, applied: 1, rejected: []})};
        }
        window.fixture[2] = {...window.fixture[2], ...window.posted.feeders.valid};
        return {ok: true, json: async () => ({ok: true, applied: 1, rejected: [
          {id: 'first', name: 'First', missing: ['Key', 'Token']},
          {id: 'second', name: 'Second', missing: ['Station ID']}
        ]})};
      }
      return {ok: true, json: async () => ({feeders: structuredClone(window.fixture)})};
    };
  `;
  const checks = `
    (async () => {
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const section = id => document.getElementById('feeder-' + id);
      const field = id => section(id).querySelector('input[data-variable="KEY"]');
      const enabled = id => section(id).querySelector('input[type="radio"]:checked').value;
      const edit = (id, value) => { field(id).value = value; field(id).dispatchEvent(new Event('input', {bubbles: true})); };
      const mode = (id, value) => section(id).querySelector('input[type="radio"][value="' + value + '"]').click();
      await load();
      edit('first', 'draft first'); mode('first', 'true');
      edit('second', 'draft second'); mode('second', 'false');
      edit('valid', 'new valid'); mode('valid', 'true');
      document.getElementById('save').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      check(Object.keys(window.posted.feeders).length === 3, 'all drafts were sent to the server for validation');
      check(window.urls.every(url => url === 'api/config'), 'API path remains relative to the proxy path');
      check(field('first').value === 'draft first' && field('second').value === 'draft second', 'rejected drafts retained');
      check(enabled('first') === 'true' && enabled('second') === 'false', 'rejected enabled drafts are retained');
      check(field('valid').value === 'new valid' && enabled('valid') === 'true', 'valid change is reloaded');
      check(document.getElementById('dirty-message').textContent === '2 unsaved changes', 'only rejected drafts remain dirty');
      const status = document.getElementById('status');
      const text = document.getElementById('status-message').textContent;
      check(!status.hidden && status.classList.contains('error') && text.includes('First: Key, Token') && text.includes('Second: Station ID') && text.includes('Other valid changes were applied.') && !text.includes('All aggregator values are stored'), 'partial result names each rejection and applied changes without claiming full success');
      check(document.getElementById('status-message').getAttribute('role') === 'status', 'notice is accessible');
      const rect = status.getBoundingClientRect();
      const actions = document.querySelector('.action-bar').getBoundingClientRect();
      check(rect.bottom <= actions.top, 'floating notice does not overlap action controls');
      document.getElementById('discard').click();
      check(field('first').value === 'old' && field('second').value === 'old', 'discard restores rejected fields');
      check(enabled('first') === 'false' && enabled('second') === 'true', 'discard retains server enabled states');
      check(field('valid').value === 'new valid' && !document.getElementById('save').disabled && document.getElementById('discard').disabled, 'discard retains applied changes and clears drafts');
      edit('first', 'corrected'); mode('first', 'true'); window.accept = true;
      document.getElementById('save').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      check(field('first').value === 'corrected' && enabled('first') === 'true', 'corrected draft can be enabled and saved');
      check(!document.getElementById('save').disabled && document.getElementById('discard').disabled && document.getElementById('status-message').textContent === 'All aggregator values are stored. You can remove the aggregator environment variables.', 'successful retry clears the draft and explains environment migration');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test("notices handle save and reload errors, dismissal, and timer resets", () => {
  const setup = `
    window.fixture = [{id: 'first', name: 'First', enabled: false, url: '', instructions: '', alternatives: '',
      fields: [{name: 'KEY', label: 'Key', required: true}], preset: false, preset_vars: [], values: {KEY: 'old'}}];
    window.nextPost = 'fail';
    window.failLoad = false;
    window.fetch = async (url, options = {}) => {
      if (options.method === 'POST') {
        if (window.nextPost === 'fail') return {ok: false, json: async () => ({error: 'Save failed'})};
        if (window.nextPost === 'timeout') throw new Error('Request timed out');
        if (window.nextPost === 'reject') return {ok: true, json: async () => ({ok: true, applied: 0, rejected: [{id: 'first', name: 'First', missing: ['Key']}]})};
        return {ok: true, json: async () => ({ok: true, applied: 1, rejected: []})};
      }
      if (window.failLoad) throw new Error('Network failed');
      return {ok: true, json: async () => ({feeders: structuredClone(window.fixture)})};
    };
    const realSetTimeout = window.setTimeout;
    const realClearTimeout = window.clearTimeout;
    window.timers = new Map();
    let timerId = 100000;
    window.setTimeout = (callback, delay) => {
      if (delay !== 10000) return realSetTimeout(callback, delay);
      const id = ++timerId; window.timers.set(id, callback); return id;
    };
    window.clearTimeout = id => { window.timers.delete(id); realClearTimeout(id); };
  `;
  const checks = `
    (async () => {
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const wait = () => new Promise(resolve => setTimeout(resolve, 0));
      const status = document.getElementById('status');
      const text = () => document.getElementById('status-message').textContent;
      await load();
      let input = document.querySelector('#feeder-first input[data-variable="KEY"]');
      input.value = 'draft'; input.dispatchEvent(new Event('input', {bubbles: true}));
      document.querySelector('#feeder-first input[value="true"]').click();
      document.getElementById('save').click(); await wait();
      check(!status.hidden && text() === 'Save failed' && input.value === 'draft', 'save error preserves draft');
      window.nextPost = 'timeout';
      document.getElementById('save').click(); await wait();
      check(text() === 'Request timed out' && input.value === 'draft' && document.querySelector('#feeder-first input[type="radio"]:checked').value === 'true' && !document.getElementById('discard').disabled, 'timeout preserves edited values and enabled state');
      const firstTimer = [...window.timers.keys()][0];
      window.nextPost = 'reject'; window.failLoad = true;
      document.getElementById('save').click(); await wait();
      check(text().includes('First: Key') && text().includes('Unable to reload configuration.') && !text().includes('Other valid changes'), 'zero-applied rejection and reload failure are both reported');
      check(document.querySelector('#feeder-first input[type="radio"]:checked').value === 'true' && input.value === 'draft', 'failed reload keeps draft and intended enabled state');
      check(window.timers.size === 1 && !window.timers.has(firstTimer), 'new notice resets the timer');
      document.getElementById('dismiss-status').click();
      check(status.hidden && window.timers.size === 0, 'dismiss button hides notice and cancels timer');
      window.failLoad = false; window.nextPost = 'success';
      document.getElementById('save').click(); await wait();
      check(text() === 'All aggregator values are stored. You can remove the aggregator environment variables.' && !status.classList.contains('error'), 'success replaces error');
      check(window.timers.size === 1, 'success has a ten-second timer');
      [...window.timers.values()][0]();
      check(status.hidden && window.timers.size === 0, 'timer dismisses notice');
      window.failLoad = true; await load();
      check(!status.hidden && text() === 'Network failed' && status.classList.contains('error'), 'load errors appear as floating notices');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test("older loads cannot overwrite newer configuration or notices", () => {
  const setup = `
    window.pending = [];
    window.fetch = () => new Promise((resolve, reject) => window.pending.push({resolve, reject}));
    window.response = name => ({ok: true, json: async () => ({feeders: [{id: 'first', name, enabled: false,
      url: '', instructions: '', alternatives: '', fields: [], preset: false, preset_vars: [], values: {}}]})});
  `;
  const checks = `
    (async () => {
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const current = load();
      window.pending[1].resolve(window.response('Newest'));
      await current;
      showStatus('Current message');
      window.pending[0].reject(new Error('Stale error'));
      await new Promise(resolve => setTimeout(resolve, 0));
      check(document.querySelector('#feeder-first h2').textContent === 'Newest', 'stale load does not replace configuration');
      check(document.getElementById('status-message').textContent === 'Current message', 'stale load does not replace notice');
      const older = load(); const newer = load();
      window.pending[3].resolve(window.response('Latest')); await newer;
      window.pending[2].resolve(window.response('Old')); await older;
      check(document.querySelector('#feeder-first h2').textContent === 'Latest', 'stale successful response is ignored');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test("select fields track user choices through saves, rejection, discard, and presets", async () => {
  const setup = `
    const format = {name: 'FORMAT', label: 'Format', required: true, type: 'select',
      options: [{value: 'beast', label: 'Beast'}, {value: 'raw1090', label: 'Raw 1090'}]};
    const feeder = (id, values, preset = false) => ({id, name: id, enabled: false, url: '', instructions: '', alternatives: '',
      fields: [format], preset, preset_vars: preset ? ['FORMAT'] : [], values});
    window.fixture = [feeder('configured', {FORMAT: 'beast'}), feeder('blank', {}), feeder('preset', {FORMAT: 'raw1090'}, true)];
    window.posts = [];
    window.rejectNext = false;
    window.fetch = async (url, options = {}) => {
      if (options.method === 'POST') {
        const payload = JSON.parse(options.body);
        window.posts.push(payload);
        if (window.rejectNext) {
          window.rejectNext = false;
          return {ok: true, json: async () => ({applied: 0, rejected: [{id: 'configured', name: 'configured', missing: ['Other field']}]})};
        }
        for (const [id, draft] of Object.entries(payload.feeders)) {
          const index = window.fixture.findIndex(item => item.id === id);
          window.fixture[index] = {...window.fixture[index], enabled: draft.enabled,
            values: {...window.fixture[index].values, ...draft.values}};
        }
        return {ok: true, json: async () => ({applied: 1, rejected: []})};
      }
      return {ok: true, json: async () => ({feeders: structuredClone(window.fixture)})};
    };
  `;
  const html = fs
    .readFileSync(path.join(staticDir, "index.html"), "utf8")
    .replace('<script src="app.js" defer></script>', "")
    .replace(
      "</body>",
      "<script>" +
        setup +
        "</script><script>" +
        fs.readFileSync(path.join(staticDir, "app.js"), "utf8") +
        "</script></body>",
    );
  const browser = spawn(
    process.env.CHROMIUM_PATH || "chromium",
    [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--remote-debugging-pipe",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
  );
  let sequence = 0;
  let buffer = "";
  const pending = new Map();
  browser.stdio[4].on("data", (chunk) => {
    buffer += chunk.toString();
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (!message.id || !pending.has(message.id)) continue;
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
  });
  const failPending = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  browser.on("error", failPending);
  browser.on("exit", () =>
    failPending(new Error("Chromium exited unexpectedly")),
  );
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Chromium timed out waiting for " + method));
      }, 10000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      browser.stdio[3].write(
        JSON.stringify({ id, method, params, sessionId }) + "\0",
      );
    });
  try {
    const { targetId } = await send("Target.createTarget", {
      url: "about:blank",
    });
    const { sessionId } = await send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    await send(
      "Page.navigate",
      { url: "data:text/html;base64," + Buffer.from(html).toString("base64") },
      sessionId,
    );
    const evaluate = async (expression) => {
      const result = await send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (result.exceptionDetails)
        throw new Error(
          result.exceptionDetails.exception?.description ||
            result.exceptionDetails.text,
        );
      return result.result.value;
    };
    await evaluate(`(async () => {
      const deadline = Date.now() + 5000;
      while (document.readyState !== 'complete' || typeof load !== 'function') {
        if (Date.now() > deadline) throw new Error('Page did not load: ' + location.href.slice(0, 100));
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      await load();
    })()`);
    const state = (id) =>
      evaluate(`(() => {
      const section = document.getElementById('feeder-${id}');
      const select = section.querySelector('select[data-variable="FORMAT"]');
      return {value: select.value, selectedIndex: select.selectedIndex, disabled: select.disabled,
        enabled: section.querySelector('input[type="radio"]:checked').value,
        saveDisabled: document.getElementById('save').disabled,
        discardDisabled: document.getElementById('discard').disabled,
        dirty: document.getElementById('dirty-message').textContent};
    })()`);
    const choose = async (id, key) => {
      await evaluate(`document.querySelector('#feeder-${id} select').focus()`);
      const keyCode = key === "Home" ? 36 : 35;
      await send(
        "Input.dispatchKeyEvent",
        { type: "keyDown", key, code: key, windowsVirtualKeyCode: keyCode },
        sessionId,
      );
      await send(
        "Input.dispatchKeyEvent",
        { type: "keyUp", key, code: key, windowsVirtualKeyCode: keyCode },
        sessionId,
      );
    };
    const click = (selector) =>
      evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const save = async () => {
      await click("#save");
      await evaluate(`new Promise(resolve => {
        const poll = () => document.getElementById('feeders').inert ? setTimeout(poll, 0) : resolve();
        poll();
      })`);
    };
    const lastPost = () => evaluate("window.posts[window.posts.length - 1]");
    const assertPost = async (id, expected) => {
      const payload = await lastPost();
      assert.deepEqual(Object.keys(payload.feeders), [
        "configured",
        "blank",
        "preset",
      ]);
      assert.deepEqual(payload.feeders[id], expected);
      assert.deepEqual(
        payload.feeders.preset.values,
        {},
        "preset values are never submitted",
      );
    };

    assert.deepEqual(await state("configured"), {
      value: "beast",
      selectedIndex: 0,
      disabled: false,
      enabled: "false",
      saveDisabled: false,
      discardDisabled: true,
      dirty: "No unsaved changes",
    });
    assert.equal(
      (await state("blank")).selectedIndex,
      -1,
      "unconfigured select starts without a choice",
    );
    assert.equal(
      (await state("blank")).value,
      "",
      "unconfigured select remains blank",
    );
    assert.equal((await state("preset")).value, "raw1090");
    assert.equal(
      (await state("preset")).disabled,
      true,
      "environment preset cannot be edited",
    );
    await evaluate("document.activeElement.blur()");
    await choose("preset", "Home");
    assert.equal(
      (await state("preset")).value,
      "raw1090",
      "keyboard input cannot change the preset",
    );
    assert.equal(
      (await state("preset")).discardDisabled,
      true,
      "preset interaction does not create a draft",
    );

    await choose("configured", "End");
    assert.equal((await state("configured")).value, "raw1090");
    assert.equal(
      (await state("configured")).saveDisabled,
      false,
      "selection enables save",
    );
    assert.equal((await state("configured")).discardDisabled, false);
    await choose("configured", "Home");
    assert.equal(
      (await state("configured")).discardDisabled,
      true,
      "returning to the baseline clears the change",
    );
    await choose("configured", "End");
    await click("#discard");
    assert.equal(
      (await state("configured")).value,
      "beast",
      "discard restores the original choice",
    );
    assert.equal((await state("configured")).discardDisabled, true);

    await choose("configured", "End");
    await save();
    await assertPost("configured", {
      enabled: false,
      values: { FORMAT: "raw1090" },
    });
    assert.equal(
      (await state("configured")).value,
      "raw1090",
      "saved choice survives reload",
    );
    assert.equal((await state("configured")).discardDisabled, true);

    await choose("configured", "Home");
    await click('#feeder-configured input[type="radio"][value="true"]');
    await evaluate("window.rejectNext = true");
    await save();
    await assertPost("configured", {
      enabled: true,
      values: { FORMAT: "beast" },
    });
    assert.equal(
      (await state("configured")).value,
      "beast",
      "rejected select draft is restored after reload",
    );
    assert.equal(
      (await state("configured")).enabled,
      "true",
      "rejected enabled draft is retained",
    );
    assert.equal(
      (await state("configured")).saveDisabled,
      false,
      "rejected choice remains dirty",
    );
    await click("#discard");
    assert.equal(
      (await state("configured")).value,
      "raw1090",
      "discard restores the server choice after rejection",
    );
    assert.equal((await state("configured")).discardDisabled, true);

    await click('#feeder-preset input[type="radio"][value="true"]');
    await save();
    await assertPost("preset", { enabled: true, values: {} });
    assert.equal((await state("preset")).value, "raw1090");
    assert.equal((await state("preset")).disabled, true);

    await click('#feeder-blank input[type="radio"][value="true"]');
    await save();
    await assertPost("blank", { enabled: false, values: { FORMAT: "" } });
    assert.equal(
      (await state("blank")).selectedIndex,
      -1,
      "saving another setting keeps the select unconfigured",
    );
    await choose("blank", "End");
    assert.equal(
      (await state("blank")).value,
      "raw1090",
      "user can select an initially blank field",
    );
    assert.equal((await state("blank")).saveDisabled, false);
    await click("#discard");
    assert.equal(
      (await state("blank")).selectedIndex,
      -1,
      "discard returns to the unconfigured state",
    );
    await choose("blank", "End");
    await click('#feeder-blank input[type="radio"][value="true"]');
    await save();
    await assertPost("blank", { enabled: true, values: { FORMAT: "raw1090" } });
    assert.equal(
      (await state("blank")).value,
      "raw1090",
      "new choice survives reload",
    );
    assert.equal((await state("blank")).discardDisabled, true);
  } finally {
    browser.kill();
  }
});
