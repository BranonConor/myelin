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
    const insetClipBounds = (clipPath, bounds) => {
      const match = /^inset\\((.+)\\)$/u.exec(clipPath);
      if (!match) return null;
      const values = match[1].split(/\\s+round\\s+/u)[0].trim().split(/\\s+/u);
      const [top, right = top, bottom = top, left = right] = values.length === 3
        ? [values[0], values[1], values[2], values[1]]
        : values.length === 2
          ? [values[0], values[1], values[0], values[1]]
          : values;
      const insets = [
        resolveInset(top, bounds.height),
        resolveInset(right, bounds.width),
        resolveInset(bottom, bounds.height),
        resolveInset(left, bounds.width),
      ];
      if (insets.some((value) => !Number.isFinite(value))) return null;
      return {
        x: bounds.x + insets[3],
        y: bounds.y + insets[0],
        width: Math.max(0, bounds.width - insets[1] - insets[3]),
        height: Math.max(0, bounds.height - insets[0] - insets[2]),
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
    const clippingAncestors = [];
    for (let current = element; current; current = current.parentElement) {
      const currentStyle = getComputedStyle(current);
      const opacity = Number.parseFloat(currentStyle.opacity);
      if (currentStyle.display === "none"
        || currentStyle.visibility === "hidden"
        || currentStyle.visibility === "collapse"
        || Number.isFinite(opacity) && opacity <= 0) paintVisible = false;
      if (current !== element) {
        if (surface === "rgba(0, 0, 0, 0)" || surface === "transparent") {
          surface = currentStyle.backgroundColor;
        }
        const bounds = current.getBoundingClientRect();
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
        let clipPathBounds = null;
        if (currentStyle.clipPath !== "none") {
          clipPathBounds = insetClipBounds(currentStyle.clipPath, {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
          });
          if (clipPathBounds) {
            const right = Math.min(ringClipBounds.x + ringClipBounds.width, clipPathBounds.x + clipPathBounds.width);
            const bottom = Math.min(ringClipBounds.y + ringClipBounds.height, clipPathBounds.y + clipPathBounds.height);
            ringClipBounds.x = Math.max(ringClipBounds.x, clipPathBounds.x);
            ringClipBounds.y = Math.max(ringClipBounds.y, clipPathBounds.y);
            ringClipBounds.width = Math.max(0, right - ringClipBounds.x);
            ringClipBounds.height = Math.max(0, bottom - ringClipBounds.y);
          } else {
            ringCoverageKnown = false;
          }
        }
        if (clippedX || clippedY || currentStyle.clipPath !== "none") {
          clippingAncestors.push({
            tag: current.tagName.toLowerCase(),
            id: current.id,
            overflowX: currentStyle.overflowX,
            overflowY: currentStyle.overflowY,
            clipPath: currentStyle.clipPath,
            clipPathBounds,
            clippedX,
            clippedY,
          });
        }
      }
    }
    const viewportClipped = outlineBounds.x < 0 || outlineBounds.y < 0
      || outlineBounds.x + outlineBounds.width > innerWidth
      || outlineBounds.y + outlineBounds.height > innerHeight;
    const ringArea = ringRects.reduce((sum, bounds) => sum + area(bounds), 0);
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
    const visibleRingArea = ringSegments.reduce((sum, bounds) => sum + area(bounds), 0);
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
      visible: document.activeElement === element && paintVisible && outlineVisible && !viewportClipped,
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
