import assert from "node:assert/strict";

export async function captureFocus(cdp, origin, route, selector) {
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
  await cdp.send("Storage.clearDataForOrigin", { origin: new URL(origin).origin, storageTypes: "all" });
  const url = new URL(`${route}?myelin-presentation=css`, origin);
  url.searchParams.set("myelin-conformance-focus", selector);
  await cdp.send("Page.navigate", { url: url.href });
  await waitForDocument(cdp);
  const frameTree = await cdp.send("Page.getFrameTree");
  const captureSheet = await cdp.send("CSS.createStyleSheet", { frameId: frameTree.frameTree.frame.id });
  await cdp.send("CSS.setStyleSheetText", {
    styleSheetId: captureSheet.styleSheetId,
    text: "html{scroll-behavior:auto!important}*,*::before,*::after{caret-color:transparent!important;transition:none!important;animation:none!important}[data-reveal]{opacity:1!important;transform:none!important}",
  });
  await cdp.evaluate("document.fonts.ready", true);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const hydration = await cdp.evaluate(`(() => {
      const root = document.querySelector("[data-myelin-root]");
      if (!root?.hasAttribute("data-myelin-prerender")) return "not-required";
      return root.dataset.myelinHydration || "pending";
    })()`);
    if (hydration === "validated" || hydration === "not-required") break;
    assert.notEqual(hydration, "mismatch", "Focus certification encountered a hydration mismatch.");
    if (attempt === 119) assert.fail("Focus certification timed out waiting for hydration.");
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await cdp.evaluate(`(() => {
    scrollTo(0, 0);
    document.activeElement?.blur?.();
  })()`);
  await settleFocusFrame(cdp);

  const sequence = [];
  let steps = 0;
  for (; steps < 80; steps += 1) {
    const matched = await cdp.evaluate(`document.activeElement?.matches(${JSON.stringify(selector)}) === true`);
    if (matched) break;
    await dispatchKey(cdp, "Tab", "Tab", 9);
    await settleFocusFrame(cdp);
    sequence.push(await cdp.evaluate(`(() => {
      const active = document.activeElement;
      return {
        tag: active?.tagName?.toLowerCase?.() ?? "",
        role: active?.getAttribute?.("role") ?? "",
        type: active?.getAttribute?.("type") ?? "",
      };
    })()`));
  }
  assert.ok(steps < 80, `Keyboard traversal did not reach focus selector ${selector}.`);

  const snapshot = () => cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error("Missing focus selector: " + ${JSON.stringify(selector)});
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const outlineWidth = Number.parseFloat(style.outlineWidth) || 0;
    const outlineOffset = Number.parseFloat(style.outlineOffset) || 0;
    const outlineExtent = outlineWidth + outlineOffset;
    const outlineBounds = {
      x: rect.x - outlineExtent,
      y: rect.y - outlineExtent,
      width: rect.width + outlineExtent * 2,
      height: rect.height + outlineExtent * 2,
    };
    const ringRects = outlineWidth > 0 ? [
      { x: outlineBounds.x, y: outlineBounds.y, width: outlineBounds.width, height: outlineWidth },
      {
        x: outlineBounds.x,
        y: outlineBounds.y + outlineBounds.height - outlineWidth,
        width: outlineBounds.width,
        height: outlineWidth,
      },
      {
        x: outlineBounds.x,
        y: outlineBounds.y + outlineWidth,
        width: outlineWidth,
        height: Math.max(0, outlineBounds.height - outlineWidth * 2),
      },
      {
        x: outlineBounds.x + outlineBounds.width - outlineWidth,
        y: outlineBounds.y + outlineWidth,
        width: outlineWidth,
        height: Math.max(0, outlineBounds.height - outlineWidth * 2),
      },
    ] : [];
    const area = (bounds) => Math.max(0, bounds.width) * Math.max(0, bounds.height);
    const intersection = (left, right) => {
      const x = Math.max(left.x, right.x);
      const y = Math.max(left.y, right.y);
      const width = Math.max(0, Math.min(left.x + left.width, right.x + right.width) - x);
      const height = Math.max(0, Math.min(left.y + left.height, right.y + right.height) - y);
      return { x, y, width, height };
    };
    const resolveInset = (value, size) => {
      if (value.endsWith("%")) return Number.parseFloat(value) / 100 * size;
      if (value.endsWith("px") || /^-?[\\d.]+$/u.test(value)) return Number.parseFloat(value);
      return Number.NaN;
    };
    const expandQuad = (values) => values.length === 3
      ? [values[0], values[1], values[2], values[1]]
      : values.length === 2
        ? [values[0], values[1], values[0], values[1]]
        : values.length === 1 ? [values[0], values[0], values[0], values[0]] : values;
    const insetClip = (clipPath, bounds) => {
      const match = /^inset\\((.+)\\)$/u.exec(clipPath);
      if (!match) return null;
      const [insetSource, roundSource] = match[1].split(/\\s+round\\s+/u);
      const [top, right, bottom, left] = expandQuad(insetSource.trim().split(/\\s+/u));
      const insets = [
        resolveInset(top, bounds.height),
        resolveInset(right, bounds.width),
        resolveInset(bottom, bounds.height),
        resolveInset(left, bounds.width),
      ];
      if (insets.some((value) => !Number.isFinite(value))) return null;
      const clipBounds = {
        x: bounds.x + insets[3],
        y: bounds.y + insets[0],
        width: Math.max(0, bounds.width - insets[1] - insets[3]),
        height: Math.max(0, bounds.height - insets[0] - insets[2]),
      };
      if (!roundSource) return { bounds: clipBounds, radii: null };
      const [horizontalSource, verticalSource = horizontalSource] = roundSource.split(/\\s*\\/\\s*/u);
      const horizontal = expandQuad(horizontalSource.trim().split(/\\s+/u))
        .map((value) => resolveInset(value, clipBounds.width));
      const vertical = expandQuad(verticalSource.trim().split(/\\s+/u))
        .map((value) => resolveInset(value, clipBounds.height));
      if ([...horizontal, ...vertical].some((value) => !Number.isFinite(value))) return null;
      const scale = Math.min(
        1,
        clipBounds.width / Math.max(1, horizontal[0] + horizontal[1]),
        clipBounds.width / Math.max(1, horizontal[3] + horizontal[2]),
        clipBounds.height / Math.max(1, vertical[0] + vertical[3]),
        clipBounds.height / Math.max(1, vertical[1] + vertical[2]),
      );
      return {
        bounds: clipBounds,
        radii: horizontal.map((rx, index) => ({ rx: rx * scale, ry: vertical[index] * scale })),
      };
    };
    const normalizeColor = (value) => {
      const context = document.createElement("canvas").getContext("2d");
      if (!context) return value;
      context.fillStyle = value;
      return context.fillStyle;
    };
    let surface = style.backgroundColor;
    let paintVisible = rect.width > 0 && rect.height > 0 && element.getClientRects().length > 0;
    let ringClipBounds = { x: 0, y: 0, width: innerWidth, height: innerHeight };
    let ringCoverageKnown = true;
    const roundedClips = [];
    const clippingAncestors = [];
    for (let current = element; current; current = current.parentElement) {
      const currentStyle = getComputedStyle(current);
      const bounds = current.getBoundingClientRect();
      const opacity = Number.parseFloat(currentStyle.opacity);
      if (currentStyle.display === "none"
        || currentStyle.visibility === "hidden"
        || currentStyle.visibility === "collapse"
        || Number.isFinite(opacity) && opacity <= 0) paintVisible = false;
      if (current !== element) {
        if (surface === "rgba(0, 0, 0, 0)" || surface === "transparent") {
          surface = currentStyle.backgroundColor;
        }
        const clipsX = currentStyle.overflowX !== "visible";
        const clipsY = currentStyle.overflowY !== "visible";
        const clippedX = clipsX
          && (outlineBounds.x < bounds.left || outlineBounds.x + outlineBounds.width > bounds.right);
        const clippedY = clipsY
          && (outlineBounds.y < bounds.top || outlineBounds.y + outlineBounds.height > bounds.bottom);
        if (clipsX) {
          const right = Math.min(ringClipBounds.x + ringClipBounds.width, bounds.right);
          ringClipBounds.x = Math.max(ringClipBounds.x, bounds.left);
          ringClipBounds.width = Math.max(0, right - ringClipBounds.x);
        }
        if (clipsY) {
          const bottom = Math.min(ringClipBounds.y + ringClipBounds.height, bounds.bottom);
          ringClipBounds.y = Math.max(ringClipBounds.y, bounds.top);
          ringClipBounds.height = Math.max(0, bottom - ringClipBounds.y);
        }
        if (clippedX || clippedY) {
          clippingAncestors.push({
            tag: current.tagName.toLowerCase(),
            id: current.id,
            overflowX: currentStyle.overflowX,
            overflowY: currentStyle.overflowY,
            clipPath: "none",
            clipPathBounds: null,
            clipPathRadii: null,
            clippedX,
            clippedY,
          });
        }
      }
      if (currentStyle.clipPath !== "none") {
        const clip = insetClip(currentStyle.clipPath, {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        });
        if (clip) {
          const right = Math.min(ringClipBounds.x + ringClipBounds.width, clip.bounds.x + clip.bounds.width);
          const bottom = Math.min(ringClipBounds.y + ringClipBounds.height, clip.bounds.y + clip.bounds.height);
          ringClipBounds.x = Math.max(ringClipBounds.x, clip.bounds.x);
          ringClipBounds.y = Math.max(ringClipBounds.y, clip.bounds.y);
          ringClipBounds.width = Math.max(0, right - ringClipBounds.x);
          ringClipBounds.height = Math.max(0, bottom - ringClipBounds.y);
          if (clip.radii?.some(({ rx, ry }) => rx > 0 && ry > 0)) roundedClips.push(clip);
        } else {
          ringCoverageKnown = false;
        }
        clippingAncestors.push({
          tag: current.tagName.toLowerCase(),
          id: current.id,
          overflowX: currentStyle.overflowX,
          overflowY: currentStyle.overflowY,
          clipPath: currentStyle.clipPath,
          clipPathBounds: clip?.bounds ?? null,
          clipPathRadii: clip?.radii ?? null,
          clippedX: false,
          clippedY: false,
        });
      }
    }
    const viewportClipped = outlineBounds.x < 0 || outlineBounds.y < 0
      || outlineBounds.x + outlineBounds.width > innerWidth
      || outlineBounds.y + outlineBounds.height > innerHeight;
    const ringArea = ringRects.reduce((sum, bounds) => sum + area(bounds), 0);
    const insideRoundedClip = (x, y, clip) => {
      const { bounds, radii } = clip;
      const corners = [
        { x: bounds.x + radii[0].rx, y: bounds.y + radii[0].ry, ...radii[0], left: true, top: true },
        { x: bounds.x + bounds.width - radii[1].rx, y: bounds.y + radii[1].ry, ...radii[1], left: false, top: true },
        { x: bounds.x + bounds.width - radii[2].rx, y: bounds.y + bounds.height - radii[2].ry, ...radii[2], left: false, top: false },
        { x: bounds.x + radii[3].rx, y: bounds.y + bounds.height - radii[3].ry, ...radii[3], left: true, top: false },
      ];
      for (const corner of corners) {
        const inHorizontalCorner = corner.left ? x < corner.x : x > corner.x;
        const inVerticalCorner = corner.top ? y < corner.y : y > corner.y;
        if (inHorizontalCorner && inVerticalCorner && corner.rx > 0 && corner.ry > 0) {
          const dx = (x - corner.x) / corner.rx;
          const dy = (y - corner.y) / corner.ry;
          if (dx * dx + dy * dy > 1) return false;
        }
      }
      return true;
    };
    const stable = (value) => Math.round(value * 1_000_000) / 1_000_000;
    const visibleEvidence = (bounds) => {
      const visible = intersection(bounds, ringClipBounds);
      if (area(visible) === 0 || roundedClips.length === 0) {
        return { area: area(visible), runs: [] };
      }
      const step = 0.5;
      const columns = Math.max(1, Math.ceil(visible.width / step));
      const rows = Math.max(1, Math.ceil(visible.height / step));
      const cellWidth = visible.width / columns;
      const cellHeight = visible.height / rows;
      let cells = 0;
      const runs = [];
      for (let row = 0; row < rows; row += 1) {
        const y = visible.y + (row + 0.5) * cellHeight;
        let runStart = -1;
        for (let column = 0; column < columns; column += 1) {
          const x = visible.x + (column + 0.5) * cellWidth;
          const painted = roundedClips.every((clip) => insideRoundedClip(x, y, clip));
          if (painted) {
            cells += 1;
            if (runStart === -1) runStart = column;
          }
          if ((!painted || column === columns - 1) && runStart !== -1) {
            const runEnd = painted && column === columns - 1 ? column + 1 : column;
            runs.push({
              x: stable(visible.x + runStart * cellWidth - rect.x),
              y: stable(visible.y + row * cellHeight - rect.y),
              width: stable((runEnd - runStart) * cellWidth),
              height: stable(cellHeight),
            });
            runStart = -1;
          }
        }
      }
      return { area: cells * cellWidth * cellHeight, runs };
    };
    const ringSegments = ringRects.map((bounds) => {
      const visible = intersection(bounds, ringClipBounds);
      if (area(visible) === 0) return { x: 0, y: 0, width: 0, height: 0 };
      return {
        x: visible.x - rect.x,
        y: visible.y - rect.y,
        width: visible.width,
        height: visible.height,
      };
    });
    const ringEvidence = ringRects.map(visibleEvidence);
    const ringVisibleLengths = ringEvidence.map((evidence) =>
      outlineWidth > 0 ? stable(evidence.area / outlineWidth) : 0);
    const ringSpatialRuns = ringEvidence.flatMap(({ runs }) => runs);
    const visibleRingArea = ringVisibleLengths.reduce((sum, length) => sum + length * outlineWidth, 0);
    const ringCoverage = ringCoverageKnown && ringArea > 0
      ? Math.round(visibleRingArea / ringArea * 1_000_000) / 1_000_000
      : null;
    const clipped = ringCoverage === null
      ? viewportClipped || clippingAncestors.length > 0
      : ringCoverage < 1;
    const normalizedOutlineColor = normalizeColor(style.outlineColor);
    const outlineVisible = outlineWidth >= 2
      && style.outlineStyle !== "none"
      && normalizedOutlineColor !== "transparent"
      && normalizedOutlineColor !== "#00000000";
    return {
      current: document.querySelector(${JSON.stringify(selector)}) === element,
      active: document.activeElement === element,
      visible: document.activeElement === element
        && paintVisible
        && outlineVisible
        && visibleRingArea > 0
        && !viewportClipped,
      paintVisible,
      outlineVisible,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      documentRect: { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width, height: rect.height },
      outlineBounds,
      outline: {
        color: normalizedOutlineColor,
        style: style.outlineStyle,
        width: style.outlineWidth,
        offset: style.outlineOffset,
        boxShadow: style.boxShadow,
      },
      surface: normalizeColor(surface),
      scroll: {
        x: scrollX,
        y: scrollY,
        targetX: rect.x,
        targetY: rect.y,
      },
      clipped,
      viewportClipped,
      ringCoverage,
      ringCoverageKnown,
      ringSegments,
      ringVisibleLengths,
      ringSpatialRuns,
      clippingAncestors,
      state: {
        selected: element.getAttribute("aria-selected"),
        pressed: element.getAttribute("aria-pressed"),
        expanded: element.getAttribute("aria-expanded"),
        current: element.getAttribute("aria-current"),
        tabIndex: element.tabIndex,
      },
      activatable: element instanceof HTMLButtonElement,
    };
  })()`);

  const native = await snapshot();
  await cdp.evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({
    block: "center",
    inline: "nearest",
    behavior: "instant"
  })`);
  await settleFocusFrame(cdp);
  await settleFocusFrame(cdp);

  const before = await snapshot();
  let pressed = { tested: false, active: false };
  if (before.activatable) {
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
      nativeVirtualKeyCode: 32,
    });
    pressed = {
      tested: true,
      active: await cdp.evaluate(`document.querySelector(${JSON.stringify(selector)})?.matches(":active") === true`),
    };
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
      nativeVirtualKeyCode: 32,
    });
    await settleFocusFrame(cdp);
    await settleFocusFrame(cdp);
  }
  const after = await snapshot();
  return {
    keyboard: { steps, sequence },
    native,
    before,
    pressed,
    after,
  };
}

async function waitForDocument(cdp) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      if (await cdp.evaluate("document.readyState === 'complete'")) return;
    } catch {
      // The execution context is replaced while navigation commits.
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for document readiness.");
}

async function settleFocusFrame(cdp) {
  await cdp.send("Page.getLayoutMetrics");
  await new Promise((resolve) => setTimeout(resolve, 16));
}

async function dispatchKey(cdp, key, code, virtualKeyCode) {
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  });
}
