// Kept self-contained so the same checks run inside the opaque preview and tests.
export function assess(lesson, facts, document, runtime) {
  const require = (condition, message) => { if (!condition) throw new Error(message); };
  const text = (id) => document.getElementById(id)?.textContent.trim() ?? "";
  const visible = (id) => {
    const element = document.getElementById(id);
    return Boolean(element && element.getClientRects().length && getComputedStyle(element).visibility !== "hidden");
  };
  const nodes = [];
  const visit = (children) => children.forEach((node) => {
    nodes.push(node); visit(node.children ?? []);
    for (const slot of node.slots ?? []) visit(slot.children);
  });
  visit(facts.structure);
  const element = (id) => nodes.find((node) => node.nodeKind === "element" && node.id === id);
  const click = (id) => {
    require(visible(id), `Keep the ${id} button visible.`);
    document.getElementById(id).click();
  };
  const state = () => runtime.getState();
  const reviewedFlow = (guarded) => {
    require(state().reviewStatus === "draft" && state().publication === "unpublished", "Start in draft and unpublished.");
    require(visible("reviewValue") && visible("publicationValue"), "Keep both status outcomes visible.");
    if (guarded) {
      require(facts.rules.some((rule) => rule.kind === "cannot" && rule.action === "publishChange"), "Add a cannot rule for publishChange.");
      runtime.invoke("publishChange");
      require(state().publication === "unpublished", "Publish must do nothing before review, even when invoked directly.");
    }
    click("review");
    require(state().reviewStatus === "reviewed" && text("reviewValue") === "reviewed", "Mark reviewed must visibly change reviewStatus to reviewed.");
    click("publish");
    require(state().publication === "published" && text("publicationValue") === "published", "After review, Publish must visibly set publication to published.");
  };
  const cards = () => {
    const uses = nodes.filter((node) => node.nodeKind === "use" && node.component === "ReviewCard");
    require(uses.length >= 2, "Use ReviewCard twice, with distinct IDs, titles, and body text.");
    const titles = uses.map((node) => node.inputs.find((input) => input.name === "title")?.value);
    const renderedCards = [...document.querySelectorAll('section[id$="-card"]')]
      .filter((node) => node.dataset.myelinInstance !== "$app" && node.getClientRects().length);
    const bodyTexts = renderedCards.map((node) => [...node.querySelectorAll('[data-myelin-kind="text"]')]
      .map((child) => child.textContent.trim()).join(" ").trim());
    const renderedTitles = renderedCards.map((node) => node.querySelector('h2[id$="-cardTitle"]')?.textContent.trim());
    require(titles.every(Boolean) && new Set(renderedTitles.filter(Boolean)).size >= 2
      && bodyTexts.every(Boolean) && new Set(bodyTexts).size >= 2, "Give each card a different visible title and different nonempty text in its body slot.");
  };
  require(runtime && document.querySelector("[data-myelin-root]")?.dataset.myelinHydration === "validated",
    "The compiled preview must initialize successfully before checking.");
  require(visible("title"), "Keep the desk heading visible.");
  switch (lesson) {
    case "intent":
      require(element("title")?.kind === "heading" && document.getElementById("title").tagName === "H1"
        && text("title") && text("title") !== "Publishing desk", "Give the visible level-1 title your own nonempty name.");
      break;
    case "structure":
      require(element("summary")?.children.some((node) => node.id === "guidance" && node.kind === "text")
        && text("guidance").length >= 12 && visible("guidance") && visible("introduction"),
      "Add guidance text (at least 12 characters) inside summary; keep introduction.");
      break;
    case "information": {
      const title = state().draftTitle;
      const derived = facts.information.find((item) => item.name === "displayTitle");
      const binding = element("proposal")?.properties.find((property) => property.name === "content");
      require(typeof title === "string" && title.trim() && title !== "A clearer welcome", "Change draftTitle to your own nonempty proposed change.");
      const references = (value, name) => value && typeof value === "object"
        && ((value.kind === "name" && value.name === name) || Object.values(value).some((child) => references(child, name)));
      require(derived?.category === "derived" && references(derived.value, "draftTitle")
        && references(binding?.expression, "displayTitle") && visible("proposal") && text("proposal") === title,
      "Keep displayTitle derived from draftTitle and proposal bound to displayTitle, so the visible value follows the information.");
      break;
    }
    case "actions":
      reviewedFlow(false);
      click("restart");
      require(state().reviewStatus === "draft" && text("reviewValue") === "draft", "Start again must visibly return reviewStatus to draft.");
      break;
    case "rules":
      require(facts.rules.some((rule) => rule.kind === "after" && rule.action === "publishChange"), "Keep the after publishChange rule.");
      reviewedFlow(true);
      break;
    case "components":
      cards(); reviewedFlow(true); break;
    case "design":
      require(facts.tokens.some((token) => token.name === "radius.control" && token.value === "16px"),
        'Set the strict radius.control token to "16px".');
      require(facts.responsive.some((point) => point.maxWidth >= 640 && point.maxWidth <= 720
        && point.rules.some((rule) => rule.operation === "stack" && rule.element === "actions")),
      "Stack actions at a breakpoint between 640 and 720 pixels.");
      require(getComputedStyle(document.getElementById("review")).borderRadius === "16px", "The actual control should have a 16px radius.");
      cards(); reviewedFlow(true); break;
    case "remix":
      require(element("summary")?.children.some((node) => node.id === "promise" && node.kind === "text")
        && text("promise").length >= 12 && visible("promise"), "Add your own visible promise text inside summary (at least 12 characters).");
      cards(); reviewedFlow(true); click("restart");
      require(state().reviewStatus === "draft" && state().publication === "unpublished"
        && text("reviewValue") === "draft" && text("publicationValue") === "unpublished",
      "Start again must visibly restore both draft and unpublished.");
      runtime.invoke("publishChange");
      require(state().publication === "unpublished", "After restarting, publishing must require a fresh review.");
      break;
    default: throw new Error("Unknown lesson.");
  }
  return "Task satisfied by this source and its compiled preview. Check may have exercised the controls; Run starts fresh.";
}
