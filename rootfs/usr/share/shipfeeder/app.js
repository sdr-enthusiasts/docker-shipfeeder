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

const feederList = document.getElementById("feeders");
const statusMessage = document.getElementById("status");
const statusText = document.getElementById("status-message");
const emptyMessage = document.getElementById("empty");
const count = document.getElementById("count");
const dirtyMessage = document.getElementById("dirty-message");
const saveButton = document.getElementById("save");
const discardButton = document.getElementById("discard");
const version = document.getElementById("version");
let feeders = [];
let baseline = {};
let saving = false;
let statusTimer;
let loadSequence = 0;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function showStatus(message, isError = false) {
  clearTimeout(statusTimer);
  statusText.textContent = message;
  statusMessage.classList.toggle("error", isError);
  statusMessage.hidden = false;
  statusTimer = setTimeout(hideStatus, 10000);
}

function hideStatus() {
  clearTimeout(statusTimer);
  statusMessage.hidden = true;
  statusText.textContent = "";
}

document.getElementById("dismiss-status").addEventListener("click", hideStatus);

function snapshot() {
  const state = {};
  for (const feeder of feeders) {
    const section = document.getElementById("feeder-" + feeder.id);
    const values = {};
    section.querySelectorAll("[data-variable]").forEach((input) => {
      if (!input.disabled) values[input.dataset.variable] = input.value;
    });
    state[feeder.id] = {
      enabled:
        section.querySelector('input[type="radio"]:checked').value === "true",
      values,
    };
  }
  return state;
}

function changes() {
  const current = snapshot();
  return Object.fromEntries(
    Object.entries(current).filter(
      ([id, value]) => JSON.stringify(value) !== JSON.stringify(baseline[id]),
    ),
  );
}

function refreshActions() {
  const changed = Object.keys(changes()).length;
  dirtyMessage.textContent = changed
    ? `${changed} unsaved ${changed === 1 ? "change" : "changes"}`
    : "No unsaved changes";
  saveButton.disabled = saving || !feeders.length;
  discardButton.disabled = saving || !changed;
}

function updateFeedingAvailability(section, feeder) {
  const radios = section.querySelectorAll('input[type="radio"]');
  const selected = section.querySelector('input[type="radio"]:checked');
  const values = { ...feeder.values };
  section.querySelectorAll("[data-variable]").forEach((input) => {
    values[input.dataset.variable] = input.value;
  });
  const configured = (feeder.env_enabled || []).some((alternative) =>
    alternative.every((condition) => {
      if (typeof condition !== "string") {
        const value = values[condition.host_port] || "";
        const separator = value.lastIndexOf(":");
        return separator > 0 && separator < value.length - 1;
      }
      const value = values[condition] || "";
      if (condition === "ADSB_CONNECTOR") {
        if (
          ["HOST", "PORT", "FORMAT", "DESCRIPTION"].some(
            (suffix) => values["ADSB_CONNECTOR_" + suffix],
          )
        )
          return false;
        const [format, host, port] = value.split(",");
        return (
          ["beast", "raw1090"].includes(format) &&
          !!host &&
          /^\d{1,5}$/.test(port || "") &&
          Number(port) >= 1 &&
          Number(port) <= 65535
        );
      }
      if (condition === feeder.enable_var || condition.endsWith("_SHAREDATA")) {
        return /^(true|1|on|yes|enabled)$/i.test(value.trim());
      }
      return !!value.trim();
    }),
  );
  const required = feeder.fields.filter((field) => field.required);
  const requiredComplete = required.every((field) =>
    (values[field.name] || "").trim(),
  );
  const complete =
    feeder.hidden_method_configured ||
    configured ||
    (requiredComplete &&
      (!required.length ||
        !(feeder.env_enabled || []).length ||
        !!feeder.enable_var));
  const missing = feeder.preset
    ? Array.isArray(feeder.missing_env_vars) &&
      feeder.missing_env_vars.length > 0
    : !complete;
  const disabled = selected.value === "false" && missing;
  radios.forEach((radio) => {
    radio.disabled = disabled;
  });
  section.querySelector(".mode").classList.toggle("unavailable", disabled);
}

function renderFeeder(feeder) {
  const section = node("section", "feeder");
  section.id = "feeder-" + feeder.id;
  const info = node("div", "feeder-info");
  const title = node("div", "feeder-title");
  const heading = node("h2", "", feeder.name);
  section.setAttribute("aria-labelledby", "title-" + feeder.id);
  heading.id = "title-" + feeder.id;
  title.append(heading);
  if (feeder.url) {
    const link = node("a", "website", "Website");
    link.href = feeder.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    title.append(link);
  }
  info.append(title);
  if (feeder.instructions)
    info.append(node("p", "description", feeder.instructions));
  const controls = node("div", "controls");
  const mode = node("fieldset", "mode");
  mode.append(node("legend", "", "Feeding"));
  for (const [value, label] of [
    ["true", "Enabled"],
    ["false", "Disabled"],
  ]) {
    const option = node("label");
    const radio = node("input");
    radio.type = "radio";
    radio.name = "enabled-" + feeder.id;
    radio.value = value;
    radio.checked = feeder.enabled === (value === "true");
    option.append(radio, document.createTextNode(label));
    mode.append(option);
  }
  controls.append(mode);
  if (feeder.preset) {
    const notice = node(
      "div",
      "notice",
      "Set by environment variables. Preset values cannot be edited here.",
    );
    if (
      Array.isArray(feeder.missing_env_vars) &&
      feeder.missing_env_vars.length
    ) {
      const missing = node("ul", "notice-missing");
      for (const name of feeder.missing_env_vars) {
        missing.append(
          node(
            "li",
            "",
            `${name} is missing - add this variable to your Docker environment to enable this aggregator.`,
          ),
        );
      }
      notice.append(missing);
    }
    controls.append(notice);
  }
  const fields = node("div", "fields");
  const preferredNames = new Set(feeder.fields.map((field) => field.name));
  const extraNames = new Set([
    ...(feeder.preset_vars || []),
    ...Object.keys(feeder.values).filter(
      (name) => feeder.values[name] !== "" && feeder.values[name] != null,
    ),
  ]);
  const extraFields = [...extraNames]
    .filter(
      (name) =>
        !preferredNames.has(name) &&
        name !== feeder.enable_var &&
        name !== "ADSB_CONNECTOR" &&
        !(feeder.env_only || []).includes(name),
    )
    .map((name) =>
      name.endsWith("_SHAREDATA")
        ? {
            name,
            label: name,
            type: "select",
            options: [
              { value: "true", label: "True" },
              { value: "false", label: "False" },
            ],
          }
        : { name, label: name, required: false },
    );
  for (const field of [
    ...feeder.fields.filter((field) => field.name !== feeder.enable_var),
    ...extraFields,
  ]) {
    const label = node("label", "field");
    const fieldLabel = node("span", "field-label", field.label);
    if (field.required) fieldLabel.append(node("span", "required", " *"));
    const input = field.type === "select" ? node("select") : node("input");
    if (field.type === "select") {
      for (const option of field.options) {
        const element = node("option", "", option.label);
        element.value = option.value;
        input.append(element);
      }
    } else {
      input.type = "text";
    }
    input.autocomplete = "off";
    input.maxLength = 4096;
    input.dataset.variable = field.name;
    input.value =
      !preferredNames.has(field.name) &&
      field.type === "select" &&
      field.name.endsWith("_SHAREDATA")
        ? /^(true|yes|on|1|enabled)$/i.test(
            String(feeder.values[field.name] || "").trim(),
          )
          ? "true"
          : "false"
        : feeder.values[field.name] || "";
    input.disabled = feeder.preset;
    label.append(fieldLabel);
    if (preferredNames.has(field.name) && field.label !== field.name) {
      label.append(node("span", "field-variable", field.name));
    }
    label.append(input);
    fields.append(label);
  }
  controls.append(fields);
  section.append(info, controls);
  updateFeedingAvailability(section, feeder);
  const update = () => {
    updateFeedingAvailability(section, feeder);
    refreshActions();
  };
  section.addEventListener("input", update);
  section.addEventListener("change", update);
  return section;
}

function render() {
  feederList.replaceChildren(...feeders.map(renderFeeder));
  count.textContent = `${feeders.length} ${feeders.length === 1 ? "AGGREGATOR" : "AGGREGATORS"}`;
  emptyMessage.hidden = feeders.length > 0;
  baseline = snapshot();
  refreshActions();
}

async function load(reportError = true) {
  const sequence = ++loadSequence;
  try {
    const response = await fetch("api/config", { cache: "no-store" });
    if (!response.ok) throw new Error("Unable to load configuration.");
    const data = await response.json();
    if (sequence !== loadSequence) return null;
    feeders = data.feeders;
    version.textContent = data.version || "unknown";
    render();
    return true;
  } catch (error) {
    if (sequence !== loadSequence) return null;
    if (reportError)
      showStatus(error.message || "Unable to load configuration.", true);
    return false;
  }
}

discardButton.addEventListener("click", () => render());
saveButton.addEventListener("click", async () => {
  if (saving || !feeders.length) return;
  const submitted = snapshot();
  ++loadSequence;
  saving = true;
  feederList.inert = true;
  refreshActions();
  try {
    const response = await fetch("api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feeders: submitted }),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Unable to save changes.");
    const rejected = result.rejected || [];
    const loaded = await load(false);
    if (loaded === null) return;
    if (loaded) {
      for (const { id } of rejected) {
        const section = document.getElementById("feeder-" + id);
        if (!section || !submitted[id]) continue;
        section.querySelector(
          `input[type="radio"][value="${submitted[id].enabled}"]`,
        ).checked = true;
        section.querySelectorAll("[data-variable]").forEach((input) => {
          if (
            !input.disabled &&
            Object.hasOwn(submitted[id].values, input.dataset.variable)
          ) {
            input.value = submitted[id].values[input.dataset.variable];
          }
        });
        updateFeedingAvailability(
          section,
          feeders.find((feeder) => feeder.id === id),
        );
      }
    }
    if (rejected.length) {
      const details = rejected
        .map(({ name, id, missing }) => `${name || id}: ${missing.join(", ")}`)
        .join("\n");
      showStatus(
        `Unable to enable or update ${rejected.length === 1 ? "aggregator" : "aggregators"}; information is missing or invalid:\n${details}${result.applied > 0 ? "\nOther valid changes were applied." : ""}\nRejected settings remain available to edit.${loaded ? "" : "\nUnable to reload configuration."}`,
        true,
      );
    } else if (!loaded) {
      showStatus("Changes saved, but unable to reload configuration.", true);
    } else {
      showStatus(
        "All aggregator values are stored. You can remove the aggregator environment variables.",
      );
    }
  } catch (error) {
    showStatus(error.message || "Unable to save changes.", true);
  } finally {
    saving = false;
    feederList.inert = false;
    refreshActions();
  }
});

load();
