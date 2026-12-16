export function projectSemanticText(element) {
  if (element.matches("pre,code")) {
    return (element.textContent ?? "").replace(/\r\n?/gu, "\n");
  }
  return (element.innerText || element.textContent || "").replace(/\s+/gu, " ").trim();
}

export const projectSemanticTextSource = `(${projectSemanticText.toString()})`;
