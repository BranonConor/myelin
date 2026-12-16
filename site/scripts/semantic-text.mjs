export function projectSemanticText(element) {
  if (element.matches("pre,code")) {
    const collect = (node) => {
      if (node.nodeType === 3) return (node.nodeValue ?? "").replace(/\r\n?/gu, "\n");
      if (node.nodeType !== 1) return "";
      if (node.tagName === "BR") return "\n";
      return [...node.childNodes].map(collect).join("");
    };
    return collect(element);
  }
  return (element.innerText || element.textContent || "").replace(/\s+/gu, " ").trim();
}

export const projectSemanticTextSource = `(${projectSemanticText.toString()})`;
