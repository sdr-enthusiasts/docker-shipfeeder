'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const staticDir = path.join(__dirname, '../rootfs/usr/share/shipfeeder');

function runBrowser(setup, checks) {
  const html = fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8')
    .replace('<link rel="stylesheet" href="style.css">', '<style>' + fs.readFileSync(path.join(staticDir, 'style.css'), 'utf8').replace(/^@import.*\n/, '') + '</style>')
    .replace('<script src="app.js" defer></script>', '')
    .replace('</body>', '<pre id="test-results">PENDING</pre><script>' + setup + '</script><script>' +
      fs.readFileSync(path.join(staticDir, 'app.js'), 'utf8') + '</script><script>' + checks + '</script></body>');
  const result = spawnSync(process.env.CHROMIUM_PATH || 'chromium', [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--window-size=375,640',
    '--virtual-time-budget=3000', '--dump-dom', 'data:text/html;base64,' + Buffer.from(html).toString('base64'),
  ], {encoding: 'utf8', timeout: 20000, maxBuffer: 2 * 1024 * 1024});
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const match = result.stdout.match(/<pre id="test-results">([^<]*)<\/pre>/);
  assert.ok(match, 'browser produced test results');
  assert.equal(match[1], 'PASS');
}

test('environment presets show preferred fields and additional aliases without changing saved controls', () => {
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
      check(!field('pelyr', 'PELYR_UDP_PORT'), 'saved-only alternative is hidden');

      window.fixture = [
        {...window.fixture[0], preset: true, preset_vars: ['PELYR_STATION_ID', 'PELYR_UDP_PORT'],
          values: {PELYR_STATION_ID: 'environment station', PELYR_FEEDER_KEY: 'saved key', PELYR_UDP_PORT: '1234'}},
        {id: 'shipxplorer', name: 'ShipXplorer', url: '', instructions: '', alternatives: '', enabled: true,
          fields: [{name: 'SHIPXPLORER_SHARING_KEY', label: 'Sharing key', required: true},
            {name: 'SHIPXPLORER_SERIAL_NUMBER', label: 'Serial number', required: true}],
          preset: true, preset_vars: ['SX_SHARING_KEY', 'SERIAL_NUMBER'],
          values: {SX_SHARING_KEY: 'alias key', SERIAL_NUMBER: 'alias serial'}}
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
      document.querySelector('#feeder-pelyr input[type="radio"][value="false"]').click();
      document.getElementById('save').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      check(JSON.stringify(window.posted) === JSON.stringify({feeders: {pelyr: {enabled: false, values: {}}}}), 'enable control saves without preset values');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test('partial saves retain rejected fields and server enabled states until discard', () => {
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
      check(enabled('first') === 'false' && enabled('second') === 'true', 'rejected enabled states reflect the server');
      check(field('valid').value === 'new valid' && enabled('valid') === 'true', 'valid change is reloaded');
      check(document.getElementById('dirty-message').textContent === '2 unsaved changes', 'only rejected drafts remain dirty');
      const status = document.getElementById('status');
      const text = document.getElementById('status-message').textContent;
      check(!status.hidden && status.classList.contains('error') && text.includes('First: Key, Token') && text.includes('Second: Station ID') && text.includes('Other valid changes were applied.'), 'partial result names each rejection and applied changes');
      check(document.getElementById('status-message').getAttribute('role') === 'status', 'notice is accessible');
      const rect = status.getBoundingClientRect();
      const actions = document.querySelector('.action-bar').getBoundingClientRect();
      check(rect.bottom <= actions.top, 'floating notice does not overlap action controls');
      document.getElementById('discard').click();
      check(field('first').value === 'old' && field('second').value === 'old', 'discard restores rejected fields');
      check(enabled('first') === 'false' && enabled('second') === 'true', 'discard retains server enabled states');
      check(field('valid').value === 'new valid' && document.getElementById('save').disabled, 'discard retains applied changes and clears drafts');
      edit('first', 'corrected'); mode('first', 'true'); window.accept = true;
      document.getElementById('save').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      check(field('first').value === 'corrected' && enabled('first') === 'true', 'corrected draft can be enabled and saved');
      check(document.getElementById('save').disabled && document.getElementById('status-message').textContent === 'Changes saved.', 'successful retry clears the draft');
      document.getElementById('test-results').textContent = 'PASS';
    })().catch(error => { document.getElementById('test-results').textContent = 'FAIL: ' + error.message; });
  `;
  runBrowser(setup, checks);
});

test('notices handle save and reload errors, dismissal, and timer resets', () => {
  const setup = `
    window.fixture = [{id: 'first', name: 'First', enabled: false, url: '', instructions: '', alternatives: '',
      fields: [{name: 'KEY', label: 'Key', required: true}], preset: false, preset_vars: [], values: {KEY: 'old'}}];
    window.nextPost = 'fail';
    window.failLoad = false;
    window.fetch = async (url, options = {}) => {
      if (options.method === 'POST') {
        if (window.nextPost === 'fail') return {ok: false, json: async () => ({error: 'Save failed'})};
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
      const firstTimer = [...window.timers.keys()][0];
      window.nextPost = 'reject'; window.failLoad = true;
      document.getElementById('save').click(); await wait();
      check(text().includes('First: Key') && text().includes('Unable to reload configuration.') && !text().includes('Other valid changes'), 'zero-applied rejection and reload failure are both reported');
      check(document.querySelector('#feeder-first input[type="radio"]:checked').value === 'false' && input.value === 'draft', 'failed reload keeps draft with prior enabled state');
      check(window.timers.size === 1 && !window.timers.has(firstTimer), 'new notice resets the timer');
      document.getElementById('dismiss-status').click();
      check(status.hidden && window.timers.size === 0, 'dismiss button hides notice and cancels timer');
      window.failLoad = false; window.nextPost = 'success';
      document.getElementById('save').click(); await wait();
      check(text() === 'Changes saved.' && !status.classList.contains('error'), 'success replaces error');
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

test('older loads cannot overwrite newer configuration or notices', () => {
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