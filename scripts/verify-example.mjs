import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

const [directory, actionName, ...expectations] = process.argv.slice(2);
if (!directory || !actionName || expectations.length === 0 || expectations.length % 2 !== 0) {
  throw new Error("Usage: verify-example <directory> <action> <state> <expected-json> [<state> <expected-json> ...]");
}

const html = await readFile(path.join(directory, "index.html"), "utf8");
const script = await readFile(path.join(directory, "app.js"), "utf8");
let clickHandler;
const root = {
  dataset: {},
  innerHTML: "",
  focus() {},
  dispatchEvent() {
    return true;
  },
};
const document = {
  documentElement: root,
  activeElement: null,
  querySelector() {
    return root;
  },
  contains() {
    return true;
  },
  getElementById() {
    return undefined;
  },
  addEventListener(type, handler) {
    if (type === "click") clickHandler = handler;
  },
};

vm.runInNewContext(script, { document, Error, JSON, Math, Number, Object, Array, String, Boolean });
if (!html.includes(`data-action="${actionName}"`) && !root.innerHTML.includes(`data-action="${actionName}"`)) {
  throw new Error(`Generated HTML does not expose action ${actionName}.`);
}
if (typeof clickHandler !== "function") {
  throw new Error("Generated runtime did not register a click handler.");
}

clickHandler({
  target: {
    closest() {
      return { dataset: { action: actionName } };
    },
  },
});

const state = JSON.parse(root.dataset.myelinState);
const verified = [];
for (let index = 0; index < expectations.length; index += 2) {
  const stateName = expectations[index];
  const expected = JSON.parse(expectations[index + 1]);
  if (state[stateName] !== expected) {
    throw new Error(`Expected ${stateName}=${JSON.stringify(expected)}, received ${JSON.stringify(state[stateName])}.`);
  }
  verified.push(`${stateName}=${JSON.stringify(expected)}`);
}
console.log(`Verified ${actionName}: ${verified.join(", ")}`);
