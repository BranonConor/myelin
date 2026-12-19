import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileDigests, inspectArtifact, inspectOutput, reportFiles, root, selectArtifact, sha } from "./artifacts.mjs";
import { launchNativeBrowser, mountedServer } from "./local-harness.mjs";
import { enhancedDispositions, errorRecord } from "./case-ledger.mjs";
import { beginEvidenceRun, preserveCurrentIndex, readCurrentComparison, supersedeReportClaims } from "./evidence-run.mjs";

const artifact = selectArtifact();
assert.equal(artifact.id, "enhanced-local", "This contract accepts only enhanced-local.");
const directory = path.join(root, artifact.reports);
let contractBytes, contract, input, output, provenance, plannedCases, receipt;
try {
assert.ok(process.env.MYELIN_EVIDENCE_EXECUTOR?.trim(), "Explicit evidence executor is required.");
assert.ok(["author", "independent"].includes(process.env.MYELIN_EVIDENCE_ROLE), "Explicit executor role is required.");
const accompanying = await readCurrentComparison(directory, artifact);
contractBytes = await readFile(path.join(root, "site/parity/enhancement-acceptance.json"));
contract = JSON.parse(contractBytes);
assert.equal(contract.profile, "myelin-accessible-enhancement-acceptance/1");
input = await inspectArtifact(artifact);
output = await inspectOutput(artifact);
provenance = process.env.MYELIN_VISUAL_CERTIFY_PROVENANCE
  ? JSON.parse(await readFile(process.env.MYELIN_VISUAL_CERTIFY_PROVENANCE, "utf8")) : null;
if (provenance) {
  assert.deepEqual(provenance.artifact, input);
  assert.deepEqual(provenance.output.files, output.files);
  assert.equal(provenance.contracts.enhancement, sha(contractBytes));
}
await mkdir(directory, { recursive: true });
plannedCases = [
  "source-and-static-contract", "mounted-dependencies",
  ...contract.widths.flatMap((width) => [false, true].map((reduced) => `responsive-reading/${width}/${reduced}`)),
  ...[false, true].map((reduced) => `native-pause-system-matrix/${reduced}`),
  "clipboard-native-write-read",
  ...["unavailable", "getter-throw", "call-throw", "rejection"].map((name) => `clipboard-controlled-failures/${name}`),
  "clipboard-latest-settlement", "worker-pause-lifecycle", "native-navigation", "static-no-javascript",
  "failed-hydration", "native-focus-observations",
];
receipt = {
  profile: contract.profile, artifact: input, contractDigest: sha(contractBytes), provenance,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  sourceTree: execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim(),
  cleanCheckout: execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim() === "",
  executor: { name: process.env.MYELIN_EVIDENCE_EXECUTOR.trim(), role: process.env.MYELIN_EVIDENCE_ROLE },
  certifiedBuild: Boolean(provenance),
  harness: await fileDigests(path.join(root, "site/scripts")),
  lockfileDigest: sha(await readFile(path.join(root, "package-lock.json"))),
  output: output.files, cases: [], completed: false, manual: contract.manual,
  limitations: contract.limitations, replacementReady: false, independentAcceptance: "pending", routeReplacementApproved: false,
};
if (accompanying) {
  const { bytes, indexRunId, comparisonRunId, indexKind } = accompanying;
  const comparison = JSON.parse(bytes);
  assert.equal(comparison.artifact, artifact.id);
  assert.deepEqual(comparison.provenance.artifact, input);
  assert.deepEqual(comparison.provenance.output.files, output.files);
  receipt.legacyComparison = { status: "recorded", report: "visual-report.json", sha256: sha(bytes),
    indexRunId, comparisonRunId, indexKind, sourceCommit: comparison.provenance.commit,
    matrix: comparison.matrix, summary: comparison.summary, dispositions: enhancedDispositions(comparison) };
} else {
  receipt.legacyComparison = { status: "not-run", reason: "No frozen comparison report accompanies this native-only execution." };
}
receipt.evidenceContext = await supersedeReportClaims(directory,
  ["certification.json", "enhancement-acceptance.json"], artifact, accompanying);
} catch (error) {
  process.stderr.write(`${error.stack}\n`);
  const priorIndex = await preserveCurrentIndex(directory);
  const failed = await beginEvidenceRun(directory,
    [...reportFiles, "certification.json", "enhancement-acceptance.json"],
    { kind: "enhancement-preflight", artifact: artifact.id, priorIndex });
  await writeFile(path.join(failed.raw, "enhancement-acceptance.json"), JSON.stringify({
    profile: "myelin-accessible-enhancement-acceptance/1", artifact: artifact.id, runId: failed.runId,
    completed: false, automatedPass: false, browserStarted: false, cases: [],
    failure: errorRecord(error, "enhancement-preflight"),
    replacementReady: false, independentAcceptance: "pending", routeReplacementApproved: false,
  }, null, 2) + "\n");
  await failed.fail(error, "enhancement-preflight");
  throw error;
}
const save = () => writeFile(path.join(directory, "enhancement-acceptance.json"), JSON.stringify(receipt, null, 2) + "\n");
const run = async (id, kind, operation) => {
  assert.ok(plannedCases.includes(id), `Undeclared acceptance case: ${id}`);
  assert.ok(!receipt.cases.some((entry) => entry.id === id), `Duplicate acceptance case: ${id}`);
  try {
    receipt.cases.push({ id, kind, pass: true, evidence: await operation() });
  } catch (error) {
    receipt.cases.push({ id, kind, pass: false, error: errorRecord(error, id) });
    process.stderr.write(`${id}: ${error.stack}\n`);
  }
  await save();
};
let server, browser;
try {
  await run("source-and-static-contract", "source", async () => {
    const controls = output.manifest.semantics.accessibleControls;
    assert.equal(controls.profile, "myelin-accessible-controls/1");
    assert.deepEqual(output.sources.accessibleControls, controls);
    assert.equal(output.sources.version, 8);
    assert.equal(controls.motion.policy, "user-pause");
    assert.equal(controls.motion.preferenceLifetime, "document");
    assert.equal(controls.motion.systemReduction, "wins");
    assert.equal(controls.motion.control.identity, contract.sourceMap.motion.control);
    assert.equal(controls.motion.target.identity, contract.sourceMap.motion.target);
    assert.equal(controls.clipboard.length, 1);
    assert.equal(controls.clipboard[0].policy, "clipboard-status");
    assert.equal(controls.clipboard[0].target.identity, contract.sourceMap.clipboard.target);
    assert.notEqual(controls.motion.target.identity, contract.sourceMap.renderer.target);
    const projection = output.manifest.semantics.prerender.staticProjection;
    assert.equal(projection.motion, "static");
    assert.deepEqual(projection.hiddenElements, ["generated-panel"]);
    assert.deepEqual(projection.controls, [{ id: "pause-motion", disabled: true, pressed: false }, { id: "copy-commands", disabled: true }]);
    return { controls, projection, project: output.manifest.project };
  });
  server = await mountedServer(artifact);
  receipt.mounts = server.mounts;
  await run("mounted-dependencies", "native-http", async () => {
    const paths = ["/myelin/enhanced-local/", "/myelin/myelin-compiled/", "/myelin/myelin-reference/", "/myelin/architecture.txt"];
    for (const route of paths) assert.equal((await fetch(server.origin + route)).status, 200, route);
    assert.equal((await fetch(server.origin + "/")).status, 404);
    return paths;
  });
  browser = await launchNativeBrowser();
  receipt.browser = browser.identity;
  const { cdp } = browser;
  const evaluate = (expression) => cdp.evaluate(expression);
  const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (expression) => {
    for (let index = 0; index < 120; index++) {
      if (await evaluate(expression)) return;
      await wait();
    }
    assert.fail(`Timed out: ${expression}`);
  };
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    globalThis.probe={render:0,pause:0,resume:0,terminated:0,failures:[],pending:[],writes:[]};
    const send=Worker.prototype.postMessage, terminate=Worker.prototype.terminate;
    Worker.prototype.postMessage=function(message,...rest) {
      if(["render","pause","resume"].includes(message.type)) probe[message.type]++;
      return send.call(this,message,...rest);
    };
    Worker.prototype.terminate=function(){probe.terminated++;return terminate.call(this)};
    document.addEventListener("myelin:clipboard-failure",event=>probe.failures.push(event.detail));
  ` });
  const navigate = async ({ width = 1440, reduced = false, javaScript = true, renderer = "css", route = artifact.route } = {}) => {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width <= 390 });
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
    await cdp.send("Emulation.setScriptExecutionDisabled", { value: !javaScript });
    await cdp.send("Page.navigate", { url: `${server.origin}/myelin/${route}?myelin-presentation=${renderer}` });
    await until('document.readyState==="complete"');
    await cdp.evaluate("document.fonts.ready", true);
    if (javaScript && route) await until('document.querySelector("[data-myelin-root]").dataset.myelinHydration==="validated"');
  };
  const key = async (key) => {
    const code = { Tab: 9, Enter: 13, " ": 32 }[key];
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key === " " ? "Space" : key,
      windowsVirtualKeyCode: code, ...(key === "Tab" ? {} : { text: key === "Enter" ? "\r" : " " }) });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: code });
  };
  const click = async (selector) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"center",behavior:"instant"})`);
    await wait(350);
    const point = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await cdp.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    }
  };
  const state = () => evaluate(`({
    pressed:document.getElementById("pause-motion").getAttribute("aria-pressed"),
    pauseName:document.getElementById("pause-motion").textContent,
    motion:document.getElementById("motion-status").textContent,
    renderer:document.getElementById("renderer-status").textContent,
    copyName:document.getElementById("copy-commands").textContent,
    copyLabel:document.getElementById("copy-commands").getAttribute("aria-label"),
    copy:document.getElementById("copy-status").textContent,
    focus:document.activeElement.id,render:probe.render,
    hash:location.hash,storage:Object.keys(localStorage)
  })`);
  const surroundingSemantics = () => evaluate(`({
    headings:[...document.querySelectorAll("h1,h2,h3")].map(e=>({tag:e.tagName,text:e.textContent})),
    sections:[...document.querySelectorAll("section")].map(e=>({
      id:e.id,name:document.getElementById(e.getAttribute("aria-labelledby"))?.textContent??e.getAttribute("aria-label")
    })),
    links:[...document.querySelectorAll("a")].map(e=>({
      name:e.textContent,href:e.getAttribute("href").startsWith("#")?e.getAttribute("href"):e.href,target:e.target,rel:e.rel
    }))
  })`);
  await navigate({ route: "myelin-compiled/" });
  const legacySemantics = await surroundingSemantics();
  for (const width of contract.widths) {
    for (const reduced of [false, true]) await run(`responsive-reading/${width}/${reduced}`, "native", async () => {
      await navigate({ width, reduced });
      const result = await evaluate(`({
        main:document.querySelectorAll("main").length, nav:document.querySelectorAll("nav").length,
        sections:document.querySelectorAll("section").length,h1:document.querySelectorAll("h1").length,
        headings:[...document.querySelectorAll("h1,h2,h3")].map(e=>({tag:e.tagName,text:e.textContent})),
        links:[...document.querySelectorAll("a")].map(e=>({name:e.textContent,href:e.getAttribute("href")})),
        overflow:document.documentElement.scrollWidth>innerWidth+1,
        motionInHero:document.getElementById("hero-status").contains(document.getElementById("pause-motion")),
        live:document.getElementById("copy-status").getAttribute("aria-live"),
        atomic:document.getElementById("copy-status").getAttribute("aria-atomic"),
        selectable:getComputedStyle(document.getElementById("commands")).userSelect!=="none"
      })`);
      assert.equal(result.main, 1); assert.equal(result.nav, 1);
      assert.equal(result.sections, 10); assert.equal(result.h1, 1);
      assert.equal(result.overflow, false); assert.equal(result.motionInHero, true);
      assert.equal(result.live, "polite"); assert.equal(result.atomic, "true"); assert.equal(result.selectable, true);
      assert.ok(result.links.some(({ href }) => href === "../myelin-reference/"));
      assert.ok(result.links.some(({ href }) => href === "../myelin-compiled/"));
      assert.deepEqual(await surroundingSemantics(), legacySemantics,
        "Unrelated heading, section-name or link semantics changed.");
      return result;
    });
  }
  const messages = output.manifest.semantics.accessibleControls.motion.messages;
  for (const reduced of [false, true]) await run(`native-pause-system-matrix/${reduced}`, "native", async () => {
    await navigate({ reduced });
    await evaluate('probe.button=document.getElementById("pause-motion");probe.motion=document.getElementById("motion-status")');
    assert.equal((await state()).motion, messages[reduced ? "motionReducedLabel" : "motionFollowLabel"]);
    const observations = [];
    for (const activation of ["pointer", "Enter", " "]) {
      if (activation === "pointer") await click("#pause-motion"); else await key(activation);
      const paused = activation !== "Enter";
      const current = await state();
      assert.equal(current.pressed, String(paused));
      assert.equal(current.pauseName, "Pause animations"); assert.equal(current.focus, "pause-motion");
      assert.equal(current.motion, messages[paused
        ? reduced ? "motionPausedReducedLabel" : "motionPausedLabel"
        : reduced ? "motionReducedLabel" : "motionFollowLabel"]);
      assert.equal(await evaluate('probe.button===document.getElementById("pause-motion")&&probe.motion===document.getElementById("motion-status")'), true);
      observations.push(current);
    }
    for (const preference of [true, false]) {
      await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: preference ? "reduce" : "no-preference" }] });
      await until(`document.getElementById("motion-status").textContent===${JSON.stringify(messages[preference ? "motionPausedReducedLabel" : "motionPausedLabel"])}`);
      assert.equal((await state()).pressed, "true");
      const animations = await evaluate('document.getAnimations().filter(a=>a.playState==="running").length');
      assert.equal(animations, 0, "Compiler animation running while paused.");
    }
    await click("#generated-tab");
    assert.equal((await state()).pressed, "true");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
    assert.equal((await state()).pressed, "true");
    await navigate({ reduced });
    assert.equal((await state()).pressed, "false", "Manual selection must reset with the document.");
    return observations;
  });
  const payload = "git clone https://github.com/BranonConor/myelin.git\ncd myelin && npm install\nnpm run policy:review";
  await run("clipboard-native-write-read", "native", async () => {
    await navigate();
    await cdp.send("Browser.grantPermissions", { origin: server.origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
    await evaluate('probe.copy=document.getElementById("copy-commands")');
    const observations = [];
    for (const activation of ["pointer", "Enter", " ", "Enter"]) {
      if (activation === "pointer") await click("#copy-commands"); else await key(activation);
      await until('document.getElementById("copy-status").textContent==="Commands copied."');
      assert.equal(await cdp.evaluate("navigator.clipboard.readText()", true), payload);
      const current = await state();
      assert.equal(current.copyName, "COPY"); assert.equal(current.copyLabel, "Copy local try commands");
      assert.equal(current.focus, "copy-commands");
      assert.equal(await evaluate('probe.copy===document.getElementById("copy-commands")'), true);
      observations.push(current);
    }
    await wait(1800);
    assert.equal((await state()).copy, "Commands copied.", "Status is persistent, not a legacy reset overlay.");
    await evaluate('probe.changes=0;new MutationObserver(r=>probe.changes+=r.length).observe(document.getElementById("copy-status"),{childList:true,characterData:true,subtree:true})');
    await click("#generated-tab"); await wait(100);
    assert.equal(await evaluate("probe.changes"), 0);
    return observations;
  });
  for (const [name, definition] of [
    ["unavailable", 'value:undefined'],
    ["getter-throw", 'get(){throw new Error("controlled getter")}'],
    ["call-throw", 'value:{writeText(){throw new Error("controlled call")}}'],
    ["rejection", 'value:{writeText(){return Promise.reject(new Error("controlled rejection"))}}'],
  ]) await run(`clipboard-controlled-failures/${name}`, "controlled-browser-fixture", async () => {
    await navigate();
    await evaluate(`Object.defineProperty(navigator,"clipboard",{configurable:true,${definition}})`);
    await click("#copy-commands");
    await until('document.getElementById("copy-status").textContent==="Could not copy the commands. Try Copy again, or select the commands and copy them manually."');
    assert.equal((await state()).copyName, "COPY");
    assert.equal((await state()).focus, "copy-commands");
    await evaluate('const r=document.createRange();r.selectNodeContents(document.getElementById("commands"));getSelection().removeAllRanges();getSelection().addRange(r)');
    assert.match(await evaluate("getSelection().toString()"), /git clone/);
    return { state: await state(), failures: await evaluate("probe.failures") };
  });
  await run("clipboard-latest-settlement", "controlled-browser-fixture", async () => {
    await navigate();
    await evaluate(`Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText(value){
      probe.writes.push(value);return new Promise((resolve,reject)=>probe.pending.push({resolve,reject}));
    }}})`);
    await click("#copy-commands");
    assert.equal((await state()).copy, "Copying commands...");
    await key("Enter");
    await evaluate("probe.pending[1].resolve()");
    await until('document.getElementById("copy-status").textContent==="Commands copied."');
    await evaluate('probe.pending[0].reject(new Error("obsolete"))');
    assert.equal((await state()).copy, "Commands copied.");
    await evaluate('myelin.invoke("copyCommands")');
    assert.equal((await state()).copy, "Commands copied.");
    await key("Enter");
    await evaluate('myelin.destroy();probe.pending[2].resolve()');
    await until('document.getElementById("copy-status").textContent==="Copy these commands, or select the text and copy it manually."');
    return { state: await state(), writes: await evaluate("probe.writes") };
  });
  await run("worker-pause-lifecycle", "native-swiftshader", async () => {
    await navigate({ renderer: "webgl" });
    await until('document.getElementById("renderer-status").textContent==="WebGL contour field"&&probe.render>1');
    const before = await state();
    await click("#pause-motion");
    const count = await evaluate("probe.render");
    await wait(350);
    assert.equal(await evaluate("probe.render"), count, "Worker submits after pause.");
    await click("#generated-tab");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 900, deviceScaleFactor: 1, mobile: false });
    await wait(350);
    assert.equal(await evaluate("probe.render"), count);
    assert.equal((await state()).renderer, before.renderer);
    assert.equal((await state()).pressed, "true");
    await click("#pause-motion");
    await until(`probe.render>${count}`);
    await evaluate('dispatchEvent(new PageTransitionEvent("pagehide"))');
    await until('!document.querySelector("[data-myelin-attachment]")');
    return { before, after: await state(), terminated: await evaluate("probe.terminated") };
  });
  await run("native-navigation", "native", async () => {
    await navigate();
    await click("#pause-motion");
    await click("#hero-primary");
    await until('location.hash==="#review"');
    assert.equal((await state()).pressed, "true");
    const target = await evaluate('({hash:location.hash,scroll:scrollY,focus:document.activeElement.id})');
    await evaluate("history.back()");
    await until('location.hash===""');
    return { target, restored: await state() };
  });
  await run("static-no-javascript", "native-static", async () => {
    await navigate({ javaScript: false });
    const staticState = await evaluate(`({
      disabled:["pause-motion","copy-commands"].map(id=>document.getElementById(id).disabled),
      guidance:document.getElementById("motion-status").textContent,
      copy:document.getElementById("copy-status").textContent,
      animations:document.getAnimations().filter(a=>a.playState==="running").length
    })`);
    assert.deepEqual(staticState.disabled, [true, true]); assert.equal(staticState.animations, 0);
    assert.match(staticState.guidance, /unavailable/); assert.match(staticState.copy, /manually/);
    return staticState;
  });
  await run("failed-hydration", "controlled-browser-fixture", async () => {
    await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
    const hook = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `
      new MutationObserver(()=>{const e=document.getElementById("pause-motion");if(e)e.dataset.myelinSource="controlled-invalid-source"}).observe(document,{childList:true,subtree:true});
    ` });
    try {
      await cdp.send("Page.navigate", { url: `${server.origin}/myelin/${artifact.route}` });
      await until('document.querySelector("[data-myelin-root]")?.dataset.myelinHydration==="mismatch"');
      assert.equal(await evaluate('document.getElementById("pause-motion").disabled&&document.getElementById("copy-commands").disabled'), true);
      return { hydration: await evaluate('document.querySelector("[data-myelin-root]").dataset.myelinHydration') };
    } finally { await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: hook.identifier }); }
  });
  await run("native-focus-observations", "native-unsuppressed", async () => {
    const observations = [];
    for (const reduced of [false, true]) for (const route of ["", "myelin-compiled/", artifact.route]) {
      await navigate({ reduced, route });
      const selector = route ? "#hero-primary" : ".hero-actions .button-light";
      for (let index = 0; index < 20; index++) {
        await key("Tab"); await wait(1100);
        if (await evaluate(`document.activeElement.matches(${JSON.stringify(selector)})`)) break;
      }
      await wait(1500);
      const observation = await evaluate(`(()=>{const e=document.activeElement,r=e.getBoundingClientRect();return {name:e.textContent,scroll:scrollY,top:r.top,bottom:r.bottom,matches:e.matches(${JSON.stringify(selector)})}})()`);
      assert.equal(observation.matches, true);
      assert.ok(observation.top >= 0 && observation.bottom <= 900);
      observations.push({ reduced, route, ...observation });
    }
    return observations;
  });
  receipt.completed = true;
} catch (error) {
  receipt.error = errorRecord(error, "setup-or-global");
  process.stderr.write(`${error.stack}\n`);
} finally {
  await browser?.close();
  await server?.close();
  receipt.summary = { planned: plannedCases.length, attempted: receipt.cases.length,
    passed: receipt.cases.filter(({ pass }) => pass).length,
    failed: receipt.cases.filter(({ pass }) => !pass).length,
    notAttempted: plannedCases.filter((id) => !receipt.cases.some((entry) => entry.id === id)) };
  receipt.automatedPass = receipt.completed && receipt.summary.failed === 0 && receipt.summary.notAttempted.length === 0;
  receipt.unexplainedDifferences = receipt.legacyComparison.dispositions?.filter(({ matchesDeclaredChange }) => !matchesDeclaredChange) ?? [];
  receipt.automatedPass &&= receipt.unexplainedDifferences.length === 0;
  await save();
  console.log(JSON.stringify({ ...receipt.summary, completed: receipt.completed, automatedPass: receipt.automatedPass }));
  if (!receipt.automatedPass) process.exitCode = 1;
}
