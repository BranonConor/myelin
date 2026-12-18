// The CSSOM rule and subscription set are private; DOM metadata never grants motion.
export function renderPageMotionRuntime(enabled: boolean): string {
  if (!enabled) return "const pageMotion = null;";
  return `const pageMotion = (() => {
  const contract = program.accessibleMotion;
  const subscribers = new Set();
  let entered = new WeakSet();
  let ownedScroll;
  let observer, ancestors = [], control, target, owner, rule, media;
  let available = false, revoked = false, manual = false, allowed = false, content;
  const resolve = (reference) => {
    const matches = [...root.querySelectorAll("[data-myelin-source]")].filter((element) =>
      element.id === reference.identity && element.dataset.myelinSource === reference.source
      && element.dataset.myelinInstance === reference.instance);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const safelyOwned = (element, reference) => element && element.id === reference.identity
    && element.dataset.myelinSource === reference.source && element.dataset.myelinInstance === reference.instance;
  const notify = () => { for (const subscription of subscribers) subscription.update(); };
  const staticOutput = () => {
    allowed = false;
    if (rule) rule.media.mediaText = "all";
    pauseReveal();
    showAllRevealElements();
    entered = new WeakSet();
    if (ownedScroll) {
      globalThis.scrollBy({ left: 0, top: 0, behavior: "instant" });
      ownedScroll = undefined;
    }
    for (const subscription of subscribers) subscription.stop();
  };
  const restore = () => {
    if (safelyOwned(control, contract.control)) {
      control.disabled = true;
      control.setAttribute("aria-pressed", "false");
    }
    if (safelyOwned(target, contract.target) && content !== undefined && target.textContent !== content) target.textContent = content;
  };
  const fail = (operation, reason) => {
    if (revoked) return;
    revoked = true;
    available = false;
    try { staticOutput(); } catch {
      reason = "pause-failed";
      for (const animation of root.getAnimations?.({ subtree: true }) ?? []) animation.pause();
    }
    for (const subscription of subscribers) {
      try { subscription.terminate(); } catch { reason = "pause-failed"; }
    }
    observer?.disconnect();
    media?.removeEventListener("change", change);
    navigator.connection?.removeEventListener?.("change", change);
    restore();
    dispatch("myelin:motion-policy-failure", { code: "MYLR6002", operation, reason });
  };
  const owned = () => root.isConnected && resolve(contract.owner) === owner
    && resolve(contract.control) === control && resolve(contract.target) === target
    && owner.contains(control) && owner.contains(target)
    && control.tagName === "BUTTON" && control.type === "button" && target.getAttribute("aria-live") === "polite"
    && ![owner, control, target].some((element) => element.closest("[hidden]"));
  const synchronize = (records = observer?.takeRecords() ?? []) => {
    if (!available || revoked) return false;
    if (records.some((record) => [...record.removedNodes].some((node) =>
      ancestors.includes(node) || node === owner || node.contains?.(owner)
      || node === control || node.contains?.(control) || node === target || node.contains?.(target))) || !owned()) {
      fail("apply", "ownership-unavailable");
      return false;
    }
    return true;
  };
  const publish = () => {
    control.disabled = false;
    control.setAttribute("aria-pressed", String(manual));
    const key = media.matches
      ? manual ? "motionPausedReducedLabel" : "motionReducedLabel"
      : manual ? "motionPausedLabel" : "motionFollowLabel";
    const value = contract.messages[key];
    if (target.textContent !== value) target.textContent = value;
  };
  const apply = () => {
    if (!synchronize()) return;
    try {
      const next = !manual && !media.matches && !document.hidden
        && navigator.connection?.saveData !== true;
      if (!next) {
        staticOutput();
      } else {
        allowed = true;
        rule.media.mediaText = "not all";
      }
      publish();
      notify();
      enhanceDocument();
    } catch {
      fail("apply", "pause-failed");
    }
  };
  const change = () => apply();
  return {
    initialize() {
      if (revoked) return;
      try {
        owner = resolve(contract.owner);
        control = resolve(contract.control);
        target = resolve(contract.target);
        content = target?.textContent;
        if (!owner || !control || !target || !owned()) return fail("initialize", "ownership-unavailable");
        const Observer = globalThis.MutationObserver ?? document.defaultView?.MutationObserver;
        if (typeof Observer !== "function") return fail("initialize", "ownership-unavailable");
        media = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
        if (!media || typeof media.matches !== "boolean" || typeof media.addEventListener !== "function"
          || typeof media.removeEventListener !== "function") return fail("initialize", "motion-state-unavailable");
        const selector = ':where(#myelin-app[data-myelin-root])';
        for (const sheet of document.styleSheets) {
          for (const candidate of sheet.cssRules) {
            if (candidate.media && candidate.cssRules?.[0]?.selectorText === selector + '::before, ' + selector + '::after') rule = candidate;
          }
        }
        if (!rule) return fail("initialize", "motion-state-unavailable");
        observer = new Observer((records) => synchronize(records));
        observer.observe(root, { childList: true, subtree: true, attributes: true,
          attributeFilter: ["id", "data-myelin-source", "data-myelin-instance", "hidden", "aria-live", "type"] });
        for (let node = root; node; node = node.parentNode) ancestors.push(node);
        for (const ancestor of ancestors.slice(1)) observer.observe(ancestor, { childList: true });
        media.addEventListener("change", change);
        navigator.connection?.addEventListener?.("change", change);
        available = true;
        apply();
      } catch {
        fail("initialize", "motion-state-unavailable");
      }
    },
    allowed() { return available && !revoked && synchronize() && allowed; },
    systemReduced() { return media?.matches === true; },
    activate(element) {
      if (element !== control || !synchronize()) return;
      manual = !manual;
      apply();
    },
    navigation(event) {
      if (event.isTrusted !== true || !synchronize()) return;
      const link = event.target.closest?.("a[href]");
      if (!link || !root.contains(link)) return;
      const url = new URL(link.href, document.location.href);
      if (url.origin !== document.location.origin || url.pathname !== document.location.pathname
        || url.search !== document.location.search || !url.hash) return;
      let destination;
      try { destination = document.getElementById(decodeURIComponent(url.hash.slice(1))); } catch { return; }
      if (destination && root.contains(destination) && !allowed) {
        event.preventDefault();
        destination.scrollIntoView({ behavior: "instant", block: "start" });
        if (document.location.hash !== url.hash) document.location.hash = url.hash;
        ownedScroll = undefined;
        return;
      }
      ownedScroll = destination && root.contains(destination)
        && globalThis.getComputedStyle?.(document.scrollingElement).scrollBehavior === "smooth"
        && Math.abs(destination.getBoundingClientRect().top) > 1
        ? { x: globalThis.scrollX, y: globalThis.scrollY } : undefined;
    },
    scrollEnd() {
      // A queued scrollend from before this fragment activation cannot end its lifetime.
      if (ownedScroll && (globalThis.scrollX !== ownedScroll.x || globalThis.scrollY !== ownedScroll.y)) ownedScroll = undefined;
    },
    revealEntry(entry) {
      if (entry.isIntersecting) entered.add(entry.target);
      return entered.has(entry.target);
    },
    reconcile(current, desired) {
      if (!synchronize()) return;
      if (current === target) {
        content = desired.textContent;
        desired.textContent = current.textContent;
      }
      if (current === control) {
        desired.disabled = false;
        desired.setAttribute("aria-pressed", String(manual));
      }
      if (current.matches?.("[data-reveal]") && current.classList.contains("is-visible")) desired.classList.add("is-visible");
    },
    refresh: apply,
    subscribe(subscription) {
      if (revoked) { subscription.terminate(); return () => {}; }
      subscribers.add(subscription);
      return () => subscribers.delete(subscription);
    },
    destroy() {
      if (revoked) return;
      try { staticOutput(); } catch { fail("apply", "pause-failed"); return; }
      revoked = true;
      available = false;
      observer?.disconnect();
      media?.removeEventListener("change", change);
      navigator.connection?.removeEventListener?.("change", change);
      restore();
      subscribers.clear();
    },
  };
})();`;
}

export function pageMotionSafetyCss(): string {
  const selector = ":where(#myelin-app[data-myelin-root])";
  return `
@media all {
  ${selector}::before, ${selector}::after { animation: none !important; }
  ${selector} *, ${selector} *::before, ${selector} *::after {
    animation: none !important; transition: none !important; scroll-behavior: auto !important;
  }
  ${selector} [data-reveal] { opacity: 1 !important; transform: none !important; }
  ${selector} [data-transition="lift"] { transform: none !important; }
}
`;
}
