export function renderClipboardStatusRuntime(enabled: boolean): string {
  if (!enabled) return "const clipboardStatus = null;";
  return `const clipboardStatus = (() => {
  const records = new Map();
  let specifications = [], targets = [];
  const report = (reason) => dispatch("myelin:feedback-failure", { code: "MYLR6003", reason });
  const matches = (reference) => [...root.querySelectorAll("[data-myelin-source]")].filter((element) =>
    element.id === reference.domId && element.dataset.myelinSource === reference.source
    && element.dataset.myelinInstance === reference.owner
    && element.dataset.myelinProjection === reference.projection);
  const safe = (element, reference) => element?.id === reference.domId
    && element.dataset.myelinSource === reference.source
    && element.dataset.myelinInstance === reference.owner
    && element.dataset.myelinProjection === reference.projection;
  const visible = (element) => element.isConnected && root.contains(element)
    && element.closest("[data-myelin-root]") === root && !element.closest("[hidden]");
  const owned = (record) => !destroyed && Boolean(feedbackRootObserver)
    && records.get(record.element) === record && record.live
    && root.isConnected && visible(record.element) && visible(record.target)
    && matches(record.specification).length === 1 && matches(record.targetSpecification).length === 1
    && safe(record.element, record.specification) && safe(record.target, record.targetSpecification)
    && record.element.tagName === "BUTTON" && record.element.type === "button"
    && record.target.getAttribute("aria-live") === "polite" && record.target.getAttribute("aria-atomic") === "true"
    && !record.target.children.length
    && (record.specification.owner === "$app"
      || committed.instances[record.specification.owner]?.generation === record.ownerGeneration);
  const restore = (record) => {
    if (safe(record.target, record.targetSpecification) && !record.target.children.length
      && record.target.textContent !== record.status.content) record.target.textContent = record.status.content;
  };
  const revoke = (record) => {
    record.generation++;
    record.live = false;
    record.status.value = undefined;
    if (presentationStatuses.get(record.target) === record.status) presentationStatuses.delete(record.target);
    restore(record);
  };
  const synchronize = (mutations = []) => {
    for (const record of records.values()) {
      if (!record.live) continue;
      if (mutations.some((mutation) => [...mutation.removedNodes].some((node) =>
        feedbackRootAncestors.includes(node) || node === record.element || node.contains?.(record.element)
        || node === record.target || node.contains?.(record.target))) || !owned(record)) {
        revoke(record);
        report("ownership-unavailable");
      }
    }
    for (const specification of specifications) {
      const result = pair(specification, false);
      if (result) result.element.disabled = !feedbackRootObserver || specification.disabled;
    }
  };
  const pair = (specification, diagnose) => {
    const controls = matches(specification);
    const targetSpecification = targets.find((target) => target.source === specification.contract.target.source
      && target.owner === specification.owner && target.projection === specification.projection);
    const candidates = targetSpecification ? matches(targetSpecification) : [];
    const reason = candidates.length === 0 ? "target-missing"
      : candidates.length > 1 ? "target-ambiguous"
      : controls.length !== 1 || !root.isConnected || !visible(controls[0]) || !visible(candidates[0])
        || controls[0].tagName !== "BUTTON" || controls[0].type !== "button"
        || !["P", "SPAN"].includes(candidates[0].tagName) || candidates[0].children.length > 0
        || candidates[0].getAttribute("aria-live") !== "polite" || candidates[0].getAttribute("aria-atomic") !== "true"
        ? "ownership-unavailable" : undefined;
    if (reason) { if (diagnose) report(reason); return undefined; }
    return { element: controls[0], target: candidates[0], targetSpecification };
  };
  const publish = (record, value) => {
    record.status.value = value;
    if (record.target.textContent !== value) record.target.textContent = value;
  };
  return {
    refresh(runtime) {
      for (const record of records.values()) {
        const specification = record.targetSpecification;
        if (specification.expression && (specification.owner === "$app" || runtime.instances[specification.owner])) {
          record.status.content = String(evaluate(specification.expression, environmentFor(specification.scope, runtime)));
        }
      }
    },
    retainedMove(element) {
      // Only a compiler reconciliation move is exempt; queued external removals were drained first.
      const mutations = feedbackRootObserver?.takeRecords() ?? [];
      synchronizeFeedbackRoot(mutations.filter((mutation) =>
        ![...mutation.removedNodes].some((node) => node === element)));
    },
    prepare(next) {
      specifications = next.controls;
      targets = next.targets;
      for (const record of records.values()) {
        const latest = targets.find((target) => target.source === record.targetSpecification.source
          && target.owner === record.targetSpecification.owner && target.projection === record.targetSpecification.projection);
        if (latest) record.status.content = latest.content;
      }
      synchronizeFeedbackRoot();
      for (const record of records.values()) {
        if (!specifications.some((specification) => specification.domId === record.specification.domId
          && specification.source === record.specification.source)
          || !targets.some((target) => target.domId === record.targetSpecification.domId
            && target.source === record.targetSpecification.source)) {
          revoke(record);
          records.delete(record.element);
        }
        if (!record.live) restore(record);
      }
    },
    reconcile() {
      if (specifications.length) observeFeedbackRoot();
      synchronizeFeedbackRoot();
      for (const specification of specifications) {
        const result = pair(specification, true);
        if (result) result.element.disabled = !feedbackRootObserver || specification.disabled;
      }
      for (const [element, record] of records) {
        if (!record.live && (matches(record.specification).some((node) => node !== element)
          || matches(record.targetSpecification).some((node) => node !== record.target))) records.delete(element);
      }
    },
    reconcileNode(current, desired) {
      const specification = specifications.find((item) => safe(current, item));
      if (specification && feedbackRootObserver && pair(specification, false)) desired.disabled = specification.disabled;
    },
    synchronize,
    capture(element) {
      synchronizeFeedbackRoot();
      const specification = specifications.find((item) => safe(element, item));
      if (!specification) return undefined;
      if (!feedbackRootObserver) return undefined;
      const result = pair(specification, true);
      if (!result || result.element !== element || element.disabled) return undefined;
      let record = records.get(element);
      if (record && (!record.live || record.target !== result.target)) {
        revoke(record);
        records.delete(element);
        record = undefined;
      }
      if (!record) {
        if (presentationStatuses.has(result.target)) { report("ownership-unavailable"); return undefined; }
        record = { ...result, specification, live: true, generation: 0,
          ownerGeneration: specification.owner === "$app" ? null : committed.instances[specification.owner]?.generation };
        record.status = { content: result.targetSpecification.content, value: undefined, isCurrent: () => owned(record) };
        records.set(element, record);
        presentationStatuses.set(result.target, record.status);
      }
      return { record, generation: record.generation };
    },
    begin(token) {
      synchronizeFeedbackRoot();
      if (!token || token.generation !== token.record.generation || !owned(token.record)) return undefined;
      const record = token.record;
      record.generation++;
      publish(record, record.specification.contract.messages.feedbackPending);
      return { record, generation: record.generation };
    },
    settle(token, failure) {
      synchronizeFeedbackRoot();
      if (!token || token.generation !== token.record.generation || !owned(token.record)) return;
      const messages = token.record.specification.contract.messages;
      publish(token.record, failure ? messages.feedbackFailure + " " + messages.feedbackRecovery : messages.feedbackSuccess);
    },
    revokeOwner(owner) {
      for (const record of records.values()) {
        if (owner === "$app" || record.specification.owner === owner) revoke(record);
      }
    },
    destroy() {
      for (const record of records.values()) revoke(record);
      records.clear();
      for (const specification of specifications) for (const element of matches(specification)) element.disabled = true;
    },
  };
})();`;
}
