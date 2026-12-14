import { performanceProfile, selectRendererSupport } from "./render/policy.js";

const canvas = document.querySelector("#signal-field");
const status = document.querySelector(".renderer-status");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const motionToggle = document.querySelector("[data-motion-toggle]");
const pointer = { x: .72, y: .24 };
let renderer;
let frame;
let active = true;
let lastFrame = 0;
let profile = performanceProfile();

function motionOverride() {
  try {
    return localStorage.getItem("myelin-motion") === "on";
  } catch (error) {
    console.warn("Unable to read the Myelin motion preference.", error);
    return false;
  }
}

function setMotionOverride(enabled) {
  try {
    if (enabled) localStorage.setItem("myelin-motion", "on");
    else localStorage.removeItem("myelin-motion");
  } catch (error) {
    console.warn("Unable to save the Myelin motion preference.", error);
  }
}

const forcedMotion = motionOverride();
document.documentElement.classList.toggle("motion-enabled", forcedMotion);
motionToggle.textContent = forcedMotion
  ? "Motion: on"
  : reducedMotion.matches
    ? "Enable motion"
    : "Motion: auto";
motionToggle.addEventListener("click", () => {
  setMotionOverride(!forcedMotion);
  location.reload();
});

async function lowPowerPreference() {
  const connection = navigator.connection;
  if (connection?.saveData) return { saveData: true, lowPower: false };
  try {
    const battery = await navigator.getBattery?.();
    return { saveData: false, lowPower: Boolean(battery && !battery.charging && battery.level < .2) };
  } catch {
    return { saveData: false, lowPower: false };
  }
}

function resize() {
  profile = performanceProfile({
    width: innerWidth,
    height: innerHeight,
    devicePixelRatio,
    coarsePointer: matchMedia("(pointer: coarse)").matches,
  });
  const width = Math.max(1, Math.floor(innerWidth * profile.dpr));
  const height = Math.max(1, Math.floor(innerHeight * profile.dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    renderer?.resize(width, height);
  }
}

function loop(time) {
  if (!active || document.hidden || !renderer) return;
  frame = requestAnimationFrame(loop);
  if (time - lastFrame < profile.frameInterval) return;
  lastFrame = time;
  renderer.render(time, pointer);
}

function start() {
  if (!renderer || frame || document.hidden || !active) return;
  frame = requestAnimationFrame(loop);
}

function stop() {
  if (frame) cancelAnimationFrame(frame);
  frame = undefined;
}

async function initializeRenderer() {
  const power = await lowPowerPreference();
  const hasWebGL = Boolean(canvas.getContext("webgl"));
  const selection = selectRendererSupport({
    hasWebGPU: Boolean(navigator.gpu),
    hasWebGL,
    reducedMotion: reducedMotion.matches && !forcedMotion,
    saveData: power.saveData && !forcedMotion,
    lowPower: power.lowPower && !forcedMotion,
  });
  if (selection === "static") {
    canvas.hidden = true;
    const constrained = !forcedMotion && (reducedMotion.matches || power.saveData || power.lowPower);
    document.documentElement.classList.toggle("contour-paused", constrained);
    status.textContent = reducedMotion.matches && !forcedMotion
      ? "Reduced-motion contour"
      : power.saveData || power.lowPower
        ? "Low-power contour"
        : "CSS contour field";
    return;
  }
  try {
    if (selection === "webgpu") {
      const { createWebGPURenderer } = await import("./render/webgpu.js");
      renderer = await createWebGPURenderer(canvas);
      status.textContent = "WebGPU contour field";
    } else {
      throw new Error("Use WebGL");
    }
  } catch {
    try {
      const { createWebGLRenderer } = await import("./render/webgl.js");
      renderer = createWebGLRenderer(canvas);
      status.textContent = "WebGL contour field";
    } catch {
      canvas.hidden = true;
      status.textContent = "Static contour system";
      return;
    }
  }
  document.documentElement.classList.add("gpu-active");
  resize();
  start();
}

addEventListener("pointermove", (event) => {
  pointer.x += (event.clientX / innerWidth - pointer.x) * .28;
  pointer.y += (1 - event.clientY / innerHeight - pointer.y) * .28;
}, { passive: true });
addEventListener("resize", resize, { passive: true });
document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
reducedMotion.addEventListener("change", () => location.reload());

const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) entry.target.classList.toggle("is-visible", entry.isIntersecting);
}, { rootMargin: "0px 0px -8% 0px", threshold: .08 });
document.querySelectorAll("[data-reveal]").forEach((element) => {
  if (element.getBoundingClientRect().top < innerHeight * 1.05) element.classList.add("is-visible");
  observer.observe(element);
});
document.documentElement.classList.add("reveal-ready");

const heroObserver = new IntersectionObserver(([entry]) => {
  active = entry.isIntersecting;
  active ? start() : stop();
}, { rootMargin: "35% 0px 35%" });
heroObserver.observe(document.querySelector(".hero"));

document.querySelectorAll("[data-review-tab]").forEach((tab) => tab.addEventListener("click", () => {
  const mode = tab.dataset.reviewTab;
  document.querySelectorAll("[data-review-tab]").forEach((candidate) => candidate.setAttribute("aria-selected", String(candidate === tab)));
  document.querySelector(".semantic-diff").hidden = mode !== "semantic";
  document.querySelector(".generated-diff").hidden = mode !== "generated";
  document.querySelector(".review-file").textContent = mode === "semantic" ? "proposed.myl" : "generated/app.js";
}));

document.querySelector("[data-copy-command]").addEventListener("click", async (event) => {
  const command = "git clone https://github.com/BranonConor/myelin.git\ncd myelin && npm install\nnpm run example:build";
  await navigator.clipboard.writeText(command);
  event.currentTarget.textContent = "Copied";
  setTimeout(() => { event.currentTarget.textContent = "Copy"; }, 1600);
});

addEventListener("pagehide", () => {
  stop();
  observer.disconnect();
  heroObserver.disconnect();
  renderer?.destroy();
}, { once: true });

initializeRenderer();
