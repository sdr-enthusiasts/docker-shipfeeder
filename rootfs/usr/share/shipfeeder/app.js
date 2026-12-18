'use strict';

const feederList = document.getElementById('feeders');
const statusMessage = document.getElementById('status');
const count = document.getElementById('count');
const dirtyMessage = document.getElementById('dirty-message');
const saveButton = document.getElementById('save');
const discardButton = document.getElementById('discard');
let feeders = [];
let baseline = {};
let saving = false;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function showStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle('error', isError);
}

function snapshot() {
  const state = {};
  for (const feeder of feeders) {
    const section = document.getElementById('feeder-' + feeder.id);
    const values = {};
    section.querySelectorAll('input[data-variable]').forEach(input => {
      if (!input.disabled) values[input.dataset.variable] = input.value;
    });
    state[feeder.id] = {enabled: section.querySelector('input[type="radio"]:checked').value === 'true', values};
  }
  return state;
}

function changes() {
  const current = snapshot();
  return Object.fromEntries(Object.entries(current).filter(([id, value]) => JSON.stringify(value) !== JSON.stringify(baseline[id])));
}

function refreshActions() {
  const changed = Object.keys(changes()).length;
  dirtyMessage.textContent = changed ? `${changed} unsaved ${changed === 1 ? 'change' : 'changes'}` : 'No unsaved changes';
  saveButton.disabled = saving || !changed;
  discardButton.disabled = saving || !changed;
}

function renderFeeder(feeder) {
  const section = node('section', 'feeder');
  section.id = 'feeder-' + feeder.id;
  const info = node('div', 'feeder-info');
  const title = node('div', 'feeder-title');
  const heading = node('h2', '', feeder.name);
  section.setAttribute('aria-labelledby', 'title-' + feeder.id);
  heading.id = 'title-' + feeder.id;
  title.append(heading);
  if (feeder.url) {
    const link = node('a', 'website', 'Website');
    link.href = feeder.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    title.append(link);
  }
  info.append(title);
  if (feeder.instructions) info.append(node('p', 'description', feeder.instructions));
  const controls = node('div', 'controls');
  const mode = node('fieldset', 'mode');
  mode.append(node('legend', '', 'Feeding'));
  for (const [value, label] of [['true', 'Enabled'], ['false', 'Disabled']]) {
    const option = node('label');
    const radio = node('input');
    radio.type = 'radio';
    radio.name = 'enabled-' + feeder.id;
    radio.value = value;
    radio.checked = feeder.enabled === (value === 'true');
    option.append(radio, document.createTextNode(label));
    mode.append(option);
  }
  controls.append(mode);
  if (feeder.preset) controls.append(node('p', 'notice', 'Set by environment variables. Preset values cannot be edited here.'));
  const fields = node('div', 'fields');
  const preferredNames = new Set(feeder.fields.map(field => field.name));
  const extraFields = (feeder.preset_vars || [])
    .filter(name => !preferredNames.has(name))
    .map(name => ({name, label: name, required: false}));
  for (const field of [...feeder.fields, ...extraFields]) {
    const label = node('label', 'field');
    const fieldLabel = node('span', 'field-label', field.label);
    if (field.required) fieldLabel.append(node('span', 'required', ' *'));
    const input = node('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.maxLength = 4096;
    input.dataset.variable = field.name;
    input.value = feeder.values[field.name] || '';
    input.disabled = feeder.preset;
    label.append(fieldLabel);
    if (preferredNames.has(field.name) && field.label !== field.name) {
      label.append(node('span', 'field-variable', field.name));
    }
    label.append(input);
    fields.append(label);
  }
  controls.append(fields);
  if (feeder.alternatives) controls.append(node('p', 'alternatives', 'Alternatives: ' + feeder.alternatives));
  section.append(info, controls);
  section.addEventListener('input', refreshActions);
  section.addEventListener('change', refreshActions);
  return section;
}

function render() {
  feederList.replaceChildren(...feeders.map(renderFeeder));
  count.textContent = `${feeders.length} ${feeders.length === 1 ? 'AGGREGATOR' : 'AGGREGATORS'}`;
  showStatus(feeders.length ? '' : 'No aggregators with web configuration metadata were found.');
  baseline = snapshot();
  refreshActions();
}

async function load() {
  try {
    const response = await fetch('api/config', {cache: 'no-store'});
    if (!response.ok) throw new Error('Unable to load configuration.');
    const data = await response.json();
    feeders = data.feeders;
    render();
  } catch (error) {
    showStatus(error.message || 'Unable to load configuration.', true);
  }
}

discardButton.addEventListener('click', () => render());
saveButton.addEventListener('click', async () => {
  const changed = changes();
  saving = true;
  feederList.inert = true;
  refreshActions();
  showStatus('Saving changes...');
  try {
    const response = await fetch('api/config', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({feeders: changed})});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to save changes.');
    await load();
    if (!statusMessage.classList.contains('error')) showStatus('Changes saved.');
  } catch (error) {
    showStatus(error.message || 'Unable to save changes.', true);
  } finally {
    saving = false;
    feederList.inert = false;
    refreshActions();
  }
});

load();