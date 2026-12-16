export function selectRendererSupport({
  hasWebGPU = false,
  hasWebGL = false,
  reducedMotion = false,
  saveData = false,
  lowPower = false,
  forced = "auto",
} = {}) {
  if (reducedMotion || saveData || lowPower) return "static";
  if (forced === "css") return "static";
  if (forced === "webgl" && hasWebGL) return "webgl";
  if (forced === "webgpu" && hasWebGPU) return "webgpu";
  if (hasWebGPU) return "webgpu";
  if (hasWebGL) return "webgl";
  return "static";
}

export function performanceProfile({ width, height, devicePixelRatio = 1, coarsePointer = false } = {}) {
  const mobile = coarsePointer || Math.min(width ?? 0, height ?? 0) < 720;
  return {
    dpr: Math.min(devicePixelRatio, mobile ? 1.35 : 1.8),
    frameInterval: mobile ? 1000 / 30 : 1000 / 60,
    mobile,
  };
}
