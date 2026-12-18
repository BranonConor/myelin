import assert from "node:assert/strict";

export function compareFocusSnapshots(oracle, candidate, thresholds) {
  const failures = [];
  const nativeGeometry = focusGeometryDelta(oracle.native.rect, candidate.native.rect);
  const nativeScroll = cssMetricDelta(oracle.native.scroll, candidate.native.scroll, ["targetX", "targetY"]);
  const geometry = focusGeometryDelta(oracle.before.rect, candidate.before.rect);
  const postGeometry = focusGeometryDelta(oracle.after.rect, candidate.after.rect);
  const outlineGeometry = cssMetricDelta(oracle.before.outline, candidate.before.outline, ["width", "offset"]);
  const outlineColor = colorDelta(oracle.before.outline.color, candidate.before.outline.color);
  const surfaceColor = colorDelta(oracle.before.surface, candidate.before.surface);
  const postOutlineGeometry = cssMetricDelta(oracle.after.outline, candidate.after.outline, ["width", "offset"]);
  const postOutlineColor = colorDelta(oracle.after.outline.color, candidate.after.outline.color);
  const postSurfaceColor = colorDelta(oracle.after.surface, candidate.after.surface);
  const sequenceMatches = JSON.stringify(oracle.keyboard.sequence) === JSON.stringify(candidate.keyboard.sequence);
  const stateMatches = JSON.stringify(oracle.before.state) === JSON.stringify(candidate.before.state)
    && JSON.stringify(oracle.after.state) === JSON.stringify(candidate.after.state);
  const ringCoverageDelta = Math.max(...["native", "before", "after"].map((phase) =>
    oracle[phase].ringCoverageKnown === candidate[phase].ringCoverageKnown
      && oracle[phase].ringCoverage !== null
      && candidate[phase].ringCoverage !== null
      ? Math.abs(oracle[phase].ringCoverage - candidate[phase].ringCoverage)
      : oracle[phase].ringCoverage === candidate[phase].ringCoverage ? 0 : 1));
  const ringSegmentDelta = Math.max(...["native", "before", "after"].map((phase) =>
    focusRingSegmentDelta(oracle[phase].ringSegments, candidate[phase].ringSegments)));
  const ringLengthDelta = Math.max(...["native", "before", "after"].map((phase) =>
    focusRingLengthDelta(oracle[phase].ringVisibleLengths, candidate[phase].ringVisibleLengths)));
  const ringSpatialDelta = Math.max(...["native", "before", "after"].map((phase) =>
    focusRingSpatialDelta(oracle[phase].ringSpatialRuns, candidate[phase].ringSpatialRuns)));
  const ringEvidenceComplete = ["native", "before", "after"].every((phase) =>
    focusRingEvidenceComplete(oracle[phase].ringVisibleLengths)
      && focusRingEvidenceComplete(candidate[phase].ringVisibleLengths)
      && focusRingSpatialEvidenceComplete(oracle[phase].ringSpatialRuns)
      && focusRingSpatialEvidenceComplete(candidate[phase].ringSpatialRuns));
  const ringPresenceMatches = ["native", "before", "after"].every((phase) =>
    focusRingPresent(oracle[phase].ringVisibleLengths) === focusRingPresent(candidate[phase].ringVisibleLengths));
  const clippingMatches = ["native", "before", "after"].every((phase) =>
    oracle[phase].clipped === candidate[phase].clipped
      && oracle[phase].ringCoverageKnown
      && candidate[phase].ringCoverageKnown)
    && ringEvidenceComplete
    && ringPresenceMatches
    && ringSegmentDelta <= thresholds.focusGeometryMaxPx
    && ringLengthDelta <= thresholds.focusGeometryMaxPx
    && ringSpatialDelta <= thresholds.focusGeometryMaxPx;

  if (!oracle.native.visible || !candidate.native.visible) failures.push("focus-native-visibility");
  if (nativeGeometry.max > thresholds.focusGeometryMaxPx) failures.push("focus-native-geometry");
  if (nativeScroll > thresholds.focusGeometryMaxPx) failures.push("focus-native-scroll");
  if (!oracle.before.visible || !candidate.before.visible) failures.push("focus-visibility");
  if (!oracle.after.visible || !candidate.after.visible) failures.push("focus-post-visibility");
  if (geometry.max > thresholds.focusGeometryMaxPx) failures.push("focus-geometry");
  if (postGeometry.max > thresholds.focusGeometryMaxPx) failures.push("focus-post-geometry");
  if (outlineGeometry > thresholds.focusGeometryMaxPx
    || oracle.before.outline.style !== candidate.before.outline.style) failures.push("focus-outline");
  if (postOutlineGeometry > thresholds.focusGeometryMaxPx
    || oracle.after.outline.style !== candidate.after.outline.style) failures.push("focus-post-outline");
  if (outlineColor > thresholds.colorChannelMax) failures.push("focus-outline-color");
  if (postOutlineColor > thresholds.colorChannelMax) failures.push("focus-post-outline-color");
  if (surfaceColor > thresholds.colorChannelMax) failures.push("focus-surface");
  if (postSurfaceColor > thresholds.colorChannelMax) failures.push("focus-post-surface");
  if (!clippingMatches) failures.push("focus-clipping");
  if (oracle.keyboard.steps !== candidate.keyboard.steps || !sequenceMatches) failures.push("focus-keyboard-order");
  if (!stateMatches) failures.push("focus-state");
  if (!oracle.after.current || !candidate.after.current
    || !oracle.after.active || !candidate.after.active) failures.push("focus-lifecycle");
  if (oracle.pressed.tested !== candidate.pressed.tested
    || oracle.pressed.tested && (!oracle.pressed.active || !candidate.pressed.active)) failures.push("focus-pressed");

  return {
    pass: failures.length === 0,
    failures,
    nativeGeometry,
    nativeScroll,
    geometry,
    postGeometry,
    outlineGeometry,
    outlineColor,
    surfaceColor,
    postOutlineGeometry,
    postOutlineColor,
    postSurfaceColor,
    ringCoverageDelta,
    ringSegmentDelta,
    ringLengthDelta,
    ringSpatialDelta,
    ringEvidenceComplete,
    ringPresenceMatches,
    clippingMatches,
    keyboard: {
      oracleSteps: oracle.keyboard.steps,
      candidateSteps: candidate.keyboard.steps,
      sequenceMatches,
    },
  };
}

function focusRingSegmentDelta(oracle = [], candidate = []) {
  if (oracle.length !== candidate.length) return Number.POSITIVE_INFINITY;
  return Math.max(0, ...oracle.flatMap((segment, index) =>
    ["x", "y", "width", "height"].map((key) => Math.abs(segment[key] - candidate[index][key]))));
}

function focusRingLengthDelta(oracle = [], candidate = []) {
  if (oracle.length !== candidate.length) return Number.POSITIVE_INFINITY;
  return Math.max(0, ...oracle.map((length, index) => Math.abs(length - candidate[index])));
}

function focusRingPresent(lengths = []) {
  return lengths.some((length) => length > 0);
}

function focusRingEvidenceComplete(lengths) {
  return Array.isArray(lengths)
    && lengths.length === 4
    && lengths.every((length) => Number.isFinite(length) && length >= 0);
}

function focusRingSpatialDelta(oracle = [], candidate = []) {
  if (oracle.length !== candidate.length) return Number.POSITIVE_INFINITY;
  return Math.max(0, ...oracle.flatMap((run, index) =>
    ["x", "y", "width", "height"].map((key) => Math.abs(run[key] - candidate[index][key]))));
}

function focusRingSpatialEvidenceComplete(runs) {
  return Array.isArray(runs)
    && runs.every((run) => ["x", "y", "width", "height"].every((key) =>
      Number.isFinite(run[key]) && (key === "x" || key === "y" || run[key] >= 0)));
}

export function focusGeometryDelta(oracle, candidate) {
  const keys = ["x", "y", "width", "height"];
  const values = keys.map((key) => Math.abs(oracle[key] - candidate[key]));
  return {
    max: Math.max(...values),
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
  };
}

function cssMetricDelta(oracle, candidate, keys) {
  return Math.max(0, ...keys.map((key) => {
    const left = Number.parseFloat(oracle[key]);
    const right = Number.parseFloat(candidate[key]);
    return Number.isFinite(left) && Number.isFinite(right) ? Math.abs(left - right) : Number.POSITIVE_INFINITY;
  }));
}

function colorDelta(left, right) {
  const a = colorChannels(left);
  const b = colorChannels(right);
  if (a.length !== b.length) return 255;
  return Math.max(...a.map((value, index) => Math.abs(value - b[index])));
}

function colorChannels(value) {
  const text = String(value);
  if (text.startsWith("#")) {
    const hex = text.slice(1);
    const expanded = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
    return expanded.match(/.{2}/gu)?.map((channel) => Number.parseInt(channel, 16)) ?? [];
  }
  const channels = text.match(/[\d.]+/gu)?.map(Number) ?? [];
  assert.ok(channels.length > 0, "Focus colors must be computed colors.");
  if (text.startsWith("color(srgb ")) return channels.map((channel) => channel * 255);
  return channels.map((channel, index) => index === 3 ? channel * 255 : channel);
}
