import { errorDiagnostic } from "./diagnostics.js";
import { sourceIdentity } from "./source-map.js";
import type { Diagnostic, LanguageVersion, MyelinDocument, StructuralNode, UiElement } from "./types.js";

export const motionMessageProperties = [
  "motionFollowLabel", "motionPausedLabel", "motionReducedLabel", "motionPausedReducedLabel",
] as const;
export const motionStatusProperties = ["motionStatus", ...motionMessageProperties] as const;

const property = (element: UiElement, name: string) => element.properties.find((item) => item.name === name);
const literalText = (element: UiElement, name: string) => {
  const item = property(element, name);
  return !item?.expression && typeof item?.value === "string" && item.value.trim().length > 0;
};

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
    if (languageVersion !== "0.7") diagnostics.push(errorDiagnostic("MYL3018", "Compiler-animation pause requires explicit languageVersion 0.7.", span));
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
