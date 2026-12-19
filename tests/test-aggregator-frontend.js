'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const staticDir = path.join(__dirname, '../rootfs/usr/share/shipfeeder');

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
  const html = fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8')
    .replace('<link rel="stylesheet" href="style.css">', '')
    .replace('<script src="app.js" defer></script>', '')
    .replace('</body>', '<pre id="test-results">PENDING</pre><script>' + setup + '</script><script>' +
      fs.readFileSync(path.join(staticDir, 'app.js'), 'utf8') + '</script><script>' + checks + '</script></body>');
  const result = spawnSync(process.env.CHROMIUM_PATH || 'chromium', [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--virtual-time-budget=3000', '--dump-dom', 'data:text/html;base64,' + Buffer.from(html).toString('base64'),
  ], {encoding: 'utf8', timeout: 20000, maxBuffer: 2 * 1024 * 1024});
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const match = result.stdout.match(/<pre id="test-results">([^<]*)<\/pre>/);
  assert.ok(match, 'browser produced test results');
  assert.equal(match[1], 'PASS');
});