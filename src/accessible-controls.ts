import { errorDiagnostic } from "./diagnostics.js";
import { sourceIdentity } from "./source-map.js";
import { hashValue } from "./hash.js";
import type { ActionDeclaration, ComponentDeclaration, Diagnostic, LanguageVersion, MyelinDocument, StructuralNode, UiElement } from "./types.js";

export const clipboardMessageProperties = [
  "feedbackPending", "feedbackSuccess", "feedbackFailure", "feedbackRecovery",
] as const;
export const clipboardStatusProperties = ["feedbackTarget", ...clipboardMessageProperties] as const;

export const motionMessageProperties = [
  "motionFollowLabel", "motionPausedLabel", "motionReducedLabel", "motionPausedReducedLabel",
] as const;
export const motionStatusProperties = ["motionStatus", ...motionMessageProperties] as const;

const property = (element: UiElement, name: string) => element.properties.find((item) => item.name === name);
const literalText = (element: UiElement, name: string) => {
  const item = property(element, name);
  return !item?.expression && typeof item?.value === "string" && item.value.trim().length > 0;
};

export interface ClipboardEntry {
  element: UiElement;
  ancestors: StructuralNode[];
  owner: string;
  actions: ActionDeclaration[];
  boundary: string;
  instance: string;
  projection: string;
}

// Conditions share their lexical identity; keyed bodies and slot fills do not.
export function clipboardEntries(document: MyelinDocument, modulePath = document.sourceFile): ClipboardEntry[] {
  const result: ClipboardEntry[] = [];
  const visit = (nodes: StructuralNode[], context: Omit<ClipboardEntry, "element">): void => {
    for (const node of nodes) {
      if (node.nodeKind === "element") result.push({ ...context, element: node });
      const nested = { ...context, ancestors: [...context.ancestors, node] };
      if (node.nodeKind === "use") {
        for (const slot of node.slots) {
          const identity = `${context.projection}/${sourceIdentity(node, modulePath)}`;
          visit(slot.children, { ...nested,
            boundary: `${context.boundary}/fill:${slot.span.start.offset}`,
            projection: `${identity}/slot:${slot.name}`,
          });
        }
      } else if (node.nodeKind === "for") {
        visit(node.children, { ...nested,
          boundary: `${context.boundary}/key:${node.span.start.offset}`,
          projection: `${context.projection}/${sourceIdentity(node, modulePath)}/{opaque-key}`,
        });
      } else {
        visit(node.children, nested);
      }
    }
  };
  visit(document.structure, { ancestors: [], owner: "$app", actions: document.actions,
    boundary: "$app", instance: "$app", projection: "$app" });
  for (const component of document.components) {
    visit(component.structure, { ancestors: [], owner: component.name, actions: component.actions,
      boundary: component.name, instance: `{instance:${modulePath}#${component.name}}`,
      projection: `{instance:${modulePath}#${component.name}}` });
  }
  return result;
}

export function clipboardPairs(document: MyelinDocument, modulePath = document.sourceFile) {
  const all = clipboardEntries(document, modulePath);
  return all.filter(({ element }) => property(element, "feedback")?.value === "clipboard-status")
    .map((control) => ({
      control,
      targets: all.filter((target) => target.boundary === control.boundary
        && target.element.id === property(control.element, "feedbackTarget")?.value),
    }));
}

export function validateAccessibleClipboard(
  document: MyelinDocument, languageVersion: LanguageVersion, diagnostics: Diagnostic[],
): void {
  const all = clipboardEntries(document);
  const pairs = clipboardPairs(document);
  for (const { control, targets } of pairs) {
    const element = control.element;
    const reference = property(element, "feedbackTarget");
    const target = targets[0];
    if (languageVersion !== "0.7" && languageVersion !== "0.8") diagnostics.push(errorDiagnostic("MYL3018", "Clipboard status requires explicit languageVersion 0.7 or 0.8.", reference?.span ?? element.span));
    if (!target && all.some((entry) => entry.element.id === reference?.value)) {
      diagnostics.push(errorDiagnostic("MYL2052", "Clipboard status cannot cross lexical component, keyed or slot-fill ownership.", reference?.span ?? element.span));
    }
    if (targets.length !== 1 || !target || !["text", "label"].includes(target.element.kind)
      || target.element.children.length > 0 || property(target.element, "live")?.value !== "polite"
      || property(target.element, "live")?.expression
      || !(target.element.content?.trim() || literalText(target.element, "content") || property(target.element, "content")?.expression)
      || ["hidden", "staticHidden"].some((name) => property(target.element, name))
      || [...(target?.ancestors ?? []), ...control.ancestors, element].some((node) =>
        node.nodeKind === "element" && ["hidden", "staticHidden"].some((name) => property(node, name)?.value === true))) {
      diagnostics.push(errorDiagnostic("MYL2049", "Clipboard status requires one visible leaf text or label with live polite and authored manual-copy guidance.", reference?.span ?? element.span));
    }
    if (target && (pairs.filter((pair) => pair.targets.some((entry) => entry.element === target.element)).length > 1
      || (target.owner === "$app" && target.boundary === "$app" && (
        document.presentationAttachments.some((attachment) => attachment.status === target.element.id)
        || all.some((entry) => entry.boundary === "$app" && property(entry.element, "motionStatus")?.value === target.element.id))))) {
      diagnostics.push(errorDiagnostic("MYL2050", "Clipboard status must have exactly one presentation owner, independent of motion and attachment status.", reference?.span ?? element.span));
    }
  }
}

export function accessibleClipboard(document: MyelinDocument, modulePath = document.sourceFile) {
  return clipboardPairs(document, modulePath).map(({ control, targets }) => {
    const target = targets[0];
    const action = control.actions.find((item) => item.name === property(control.element, "action")?.value);
    if (targets.length !== 1 || !target || !action) throw new Error("Invalid checked clipboard status contract.");
    const reference = (entry: ClipboardEntry) => ({
      identity: entry.element.id, source: sourceIdentity(entry.element, modulePath),
      instance: entry.instance, projection: entry.projection,
    });
    return {
      policy: "clipboard-status" as const,
      control: reference(control), target: reference(target),
      action: { identity: action.name, source: hashValue({ module: modulePath, owner: control.owner,
        kind: "action", identity: action.name, offset: action.span.start.offset }),
        owner: control.owner, instance: control.instance, span: action.span },
      messages: Object.fromEntries(clipboardMessageProperties.map((name) => [name, property(control.element, name)!.value as string])),
    };
  });
}

export function validateClipboardPlacement(
  document: MyelinDocument,
  diagnostics: Diagnostic[],
  resolve: (module: string, name: string) => { module: string; component: ComponentDeclaration; document: MyelinDocument } | undefined =
    (module, name) => {
      const component = document.components.find((item) => item.name === name);
      return component ? { module, component, document } : undefined;
    },
): void {
  interface Projection { nodes: StructuralNode[]; module: string; document: MyelinDocument; slots: Map<string, Projection> }
  const reported = new Set<UiElement>();
  const visit = (nodes: StructuralNode[], module: string, source: MyelinDocument, hidden: boolean,
    slots: Map<string, Projection>, stack: Set<ComponentDeclaration>): void => {
    const targets = new Set(clipboardPairs(source).flatMap((pair) => pair.targets.map((entry) => entry.element)));
    for (const node of nodes) {
      if (node.nodeKind === "use") {
        const resolved = resolve(module, node.component);
        if (!resolved || stack.has(resolved.component)) continue;
        const fills = new Map(node.slots.map((slot) => [slot.name, { nodes: slot.children, module, document: source, slots }]));
        visit(resolved.component.structure, resolved.module, resolved.document, hidden, fills, new Set([...stack, resolved.component]));
      } else if (node.nodeKind === "slot") {
        const fill = slots.get(node.name);
        if (fill) visit(fill.nodes, fill.module, fill.document, hidden, fill.slots, stack);
      } else {
        const concealed = hidden || (node.nodeKind === "element"
          && ["hidden", "staticHidden"].some((name) => property(node, name)?.value === true));
        if (concealed && node.nodeKind === "element" && !reported.has(node)
          && (targets.has(node) || property(node, "feedback")?.value === "clipboard-status")) {
          reported.add(node);
          diagnostics.push(errorDiagnostic("MYL2049", "Clipboard status cannot be placed under a statically hidden component or slot ancestor.", property(node, "feedbackTarget")?.span ?? node.span));
        }
        visit(node.children, module, source, concealed, slots, stack);
      }
    }
  };
  visit(document.structure, document.project?.entryFile ?? document.sourceFile, document, false, new Map(), new Set());
}

interface Entry {
  element: UiElement;
  ancestors: StructuralNode[];
  component: boolean;
}

function entries(document: MyelinDocument): Entry[] {
  const result: Entry[] = [];
  const visit = (nodes: StructuralNode[], ancestors: StructuralNode[], component: boolean): void => {
    for (const node of nodes) {
      if (node.nodeKind === "element") result.push({ element: node, ancestors, component });
      visit(node.children, [...ancestors, node], component);
      if (node.nodeKind === "use") {
        for (const slot of node.slots) visit(slot.children, [...ancestors, node], component);
      }
    }
  };
  visit(document.structure, [], false);
  for (const component of document.components) visit(component.structure, [], true);
  return result;
}

export function validateAccessibleMotion(
  document: MyelinDocument, languageVersion: LanguageVersion, diagnostics: Diagnostic[],
): void {
  const all = entries(document);
  const owners = all.filter(({ element }) => property(element, "motion")?.value === "user-pause");
  const opted = all.filter(({ element }) => property(element, "motion")?.value === "user-pause"
    || motionStatusProperties.some((name) => property(element, name)));
  if (!opted.length) return;
  for (const entry of opted) {
    const element = entry.element;
    const span = element.properties.find((item) => motionStatusProperties.includes(item.name as typeof motionStatusProperties[number])
      || (item.name === "motion" && item.value === "user-pause"))!.span;
    if (languageVersion !== "0.7" && languageVersion !== "0.8") diagnostics.push(errorDiagnostic("MYL3018", "Compiler-animation pause requires explicit languageVersion 0.7 or 0.8.", span));
    if (entry.component || entry.ancestors.some((ancestor) => ancestor.nodeKind !== "element")) {
      diagnostics.push(errorDiagnostic("MYL2052", "Animation pause ownership requires unconditional document structure outside components, slots and loops.", span));
    }
    if (motionStatusProperties.some((name) => property(element, name))
      && !owners.some(({ element: owner }) => entry.ancestors.includes(owner))) {
      diagnostics.push(errorDiagnostic("MYL2051", "Motion status properties require a user-pause screen and its motion-control button.", span));
    }
  }
  for (const { element: owner } of owners) {
    if (owner.kind !== "screen" || all.filter(({ element }) => property(element, "motion")).length !== 1) {
      diagnostics.push(errorDiagnostic("MYL2029", "Animation pause requires the document's sole motion policy screen.", property(owner, "motion")!.span));
    }
    const controls = all.filter(({ element, ancestors }) => ancestors.includes(owner) && property(element, "motionControl"));
    if (owners.length !== 1 || controls.length !== 1) {
      diagnostics.push(errorDiagnostic("MYL2051", "Animation pause requires exactly one screen owner and exactly one motion control.", property(owner, "motion")!.span));
    }
    for (const entry of controls) {
      const control = entry.element;
      const reference = property(control, "motionStatus");
      const caption = property(control, "content");
      if (control.kind !== "button" || property(control, "motionControl")?.value !== true
        || !motionStatusProperties.every((name) => literalText(control, name))
        || (caption ? !literalText(control, "content") : !control.content?.trim())
        || (property(control, "label") && !literalText(control, "label"))
        || control.children.length > 0
        || ["action", "submit", "feedback", "enabledLabel", "disabledLabel", "disabled"].some((name) => property(control, name))) {
        diagnostics.push(errorDiagnostic("MYL2051", "Animation pause control requires a stable literal name and all five motion status properties, without action, submit, feedback, disabled or legacy labels.", reference?.span ?? control.span));
      }
      if (entry.component || entry.ancestors.some((node) => node.nodeKind !== "element")) {
        diagnostics.push(errorDiagnostic("MYL2052", "Motion controls must have an unconditional document lifetime.", control.span));
      }
      const targets = all.filter(({ element, component }) => !component && element.id === reference?.value);
      const target = targets[0];
      if (!target && all.some(({ element, component }) => component && element.id === reference?.value)) {
        diagnostics.push(errorDiagnostic("MYL2052", "A document motion reference cannot target a reusable component's private identity.", reference?.span ?? control.span));
      }
      if (targets.length !== 1 || !target || !["text", "label"].includes(target.element.kind)
        || target.element.children.length > 0 || property(target.element, "live")?.value !== "polite"
        || !((target.element.content?.trim()) || literalText(target.element, "content") || property(target.element, "content")?.expression)
        || ["hidden", "staticHidden"].some((name) => property(target.element, name))
        || [...(target?.ancestors ?? []), ...entry.ancestors, control].some((node) =>
          node.nodeKind === "element" && ["hidden", "staticHidden"].some((name) => property(node, name)?.value === true))) {
        diagnostics.push(errorDiagnostic("MYL2049", "Motion status must reference one visible leaf text or label with live polite and authored unavailable guidance.", reference?.span ?? control.span));
      }
      if (target && (!target.ancestors.includes(owner) || target.ancestors.some((node) => node.nodeKind !== "element"))) {
        diagnostics.push(errorDiagnostic("MYL2052", "Motion status must share the screen's unconditional document lifetime.", reference?.span ?? control.span));
      }
      if (target && (document.presentationAttachments.some((attachment) => attachment.status === target.element.id)
        || all.filter(({ element }) => property(element, "motionStatus")?.value === target.element.id).length > 1)) {
        diagnostics.push(errorDiagnostic("MYL2050", "Motion status must have exactly one presentation owner, independent of attachment status.", reference?.span ?? control.span));
      }
    }
    for (const { element, ancestors } of all) {
      if (ancestors.includes(owner) && motionStatusProperties.some((name) => property(element, name))
        && !property(element, "motionControl")) {
        diagnostics.push(errorDiagnostic("MYL2051", "Motion status properties belong only to the motion-control button.", element.span));
      }
    }
  }
}

export function accessibleMotion(document: MyelinDocument, modulePath = document.sourceFile) {
  const all = entries(document);
  const owner = all.find(({ element }) => property(element, "motion")?.value === "user-pause")?.element;
  if (!owner) return null;
  const control = all.find(({ element, ancestors }) => ancestors.includes(owner) && property(element, "motionControl")?.value === true)?.element;
  const target = all.find(({ element, component }) => !component && element.id === (control && property(control, "motionStatus")?.value))?.element;
  if (!control || !target) throw new Error("Invalid checked animation pause contract.");
  const reference = (element: UiElement) => ({
    identity: element.id, source: sourceIdentity(element, modulePath), instance: "$app", projection: "$app",
  });
  return {
    policy: "user-pause" as const,
    owner: reference(owner), control: reference(control), target: reference(target),
    messages: Object.fromEntries(motionMessageProperties.map((name) => [name, property(control, name)!.value as string])),
    preferenceLifetime: "document" as const,
    systemReduction: "wins" as const,
  };
}
