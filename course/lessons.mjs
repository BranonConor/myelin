export const courseVersion = 1;

export const cardSource = `module
  export component ReviewCard
    inputs
      title: string
    slots
      body: structure one
    structure
      section card
        heading cardTitle content = title level 2
        slot body
`;

const first = `app "Publishing desk"
  structure
    screen desk
      section summary
        heading title "Publishing desk" level 1
        text introduction "A small place to review a change before it goes live."
`;
const named = first.replace('heading title "Publishing desk"', 'heading title "My review desk"');
const explained = named.replace('        text introduction', '        text guidance "Review the change, then publish when it is ready."\n        text introduction');
const informed = `app "Publishing desk"
  information
    draftTitle: information string = "A clearer welcome"
    note: temporary string = "Read the proposed change."
    displayTitle: derived string = draftTitle
    reviewStatus: status ReviewStatus = draft | reviewed
    publication: status Publication = unpublished | published

  structure
    screen desk
      section summary
        heading title "My review desk" level 1
        heading proposal content = displayTitle level 2
        text guidance "Review the change, then publish when it is ready."
        text noteText content = note
        text reviewValue content = reviewStatus
        text publicationValue content = publication
`;
const informedSolution = informed.replace('"A clearer welcome"', '"A kinder error message"');
const actions = `${informedSolution}      group actions
        button review "Mark reviewed" action reviewChange
        button publish "Publish" action publishChange
        button restart "Start again" action startAgain

  behavior
    action reviewChange
      set reviewStatus = draft
    action publishChange
      set publication = published
    action startAgain
      set reviewStatus = draft
      set publication = unpublished
`;
const actionSolution = actions.replace('action reviewChange\n      set reviewStatus = draft', 'action reviewChange\n      set reviewStatus = reviewed');
const guard = `${actionSolution}
  rules
    cannot publishChange unless true
    after publishChange
      publication = published
`;
const guardSolution = guard.replace('unless true', 'unless reviewStatus = reviewed');
const oneCard = guardSolution.replace('  information', '  import { ReviewCard } from "./review-card.myl"\n\n  information')
  .replace('      group actions', `      use ReviewCard checklist
        input title = "Before publishing"
        slot body
          text checklistText "Read the change aloud."
      group actions`);
const twoCards = oneCard.replace('      group actions', `      use ReviewCard audience
        input title = "Who this helps"
        slot body
          text audienceText "People meeting the product for the first time."
      group actions`);
const styled = `${twoCards}
  responsive
    breakpoint compact max 520
      stack actions

  design
    token color.accent = "#285f52"
    token radius.control = "8px"
`;
const styledSolution = styled.replace('max 520', 'max 680').replace('"8px"', '"16px"');
const remix = styledSolution.replace('      set publication = unpublished\n', '');
const remixSolution = remix.replace('        text guidance', '        text promise "Every published change has had a human review."\n        text guidance')
  .replace('action startAgain\n      set reviewStatus = draft', 'action startAgain\n      set reviewStatus = draft\n      set publication = unpublished');

export const lessons = [
  {
    id: "intent", title: "Say what the product shows", minutes: "4-6",
    concept: "Myelin describes what an interface shows, knows, does, and guarantees. It is a programming language, not a prompt. This small publishing desk is strict source: the compiler has no creative decision to make.",
    observe: "Run the starter. Which line becomes the big heading? Predict what will change if you edit the app name instead: that name sets the document title, not the visible heading.",
    task: "Give the visible heading with ID title your own nonempty name. Keep it a level-1 heading. Leave the app name alone to see the difference.",
    hint: 'Edit the quoted words after heading title, not app. Keep level 1.',
    takeaway: "The same source, accepted choices, configuration, and compiler produce the same output. Check and build never call a model. Optional feel/prefer choices are different: they must become inspectable accepted data before a normal build. We leave those out here.",
    starter: first, solution: named,
  },
  {
    id: "structure", title: "Give the page a shape", minutes: "5-7",
    concept: "A screen contains a section; the section contains a heading and text. These become ordinary semantic HTML, not a screenshot. Indentation says what belongs inside what: exactly two spaces per level, no tabs or braces.",
    observe: "Run this snapshot, then open index.html below the preview. Find the main, section, h1, and p elements. What would moving a text line two spaces left mean?",
    task: "Inside section summary, add another text element with ID guidance that tells a reviewer what to do. Use at least a short sentence (12 characters). Keep introduction too.",
    hint: 'At the same indentation as text introduction, add: text guidance "Read the change before publishing."',
    takeaway: "The words you write become content; element kinds and nesting carry meaning. IDs name product elements for rules and responsive changes. Accessibility declarations are not a certification.",
    starter: named, solution: explained,
  },
  {
    id: "information", title: "Connect information to the page", minutes: "5-7",
    concept: "information describes what the product knows. A temporary value belongs to this interaction. A derived value is calculated from other values rather than changed directly. Here displayTitle follows draftTitle, and content = displayTitle binds the heading to it.",
    observe: "Run and find the proposed change below the desk heading. Predict which visible text follows draftTitle. note is temporary; changing it would affect a different line.",
    task: "Change draftTitle to a different nonempty proposed change. Keep displayTitle derived from it and keep proposal bound to displayTitle: do not hard-code the visible heading.",
    hint: 'Change "A clearer welcome" in the information block to your own proposed change. Leave the derived and content = lines intact.',
    takeaway: "The current remembered category also describes information; it does not secretly save to disk. Persistence needs an explicit operation through trusted setup. The course's saved editor drafts are a host feature, not Myelin remembered state.",
    starter: informed, solution: informedSolution,
  },
  {
    id: "actions", title: "Make a click mean something", minutes: "5-7",
    concept: "A button names an action. An action changes typed information, and bound text updates. Status declarations list a small set of product states; the first case is the starting state.",
    observe: "Run and click Mark reviewed. It currently leaves the status at draft. Predict the one change needed to make the action's name true.",
    task: "Make Mark reviewed move reviewStatus from draft to reviewed, visibly. Keep Start again able to return to draft. Check will exercise the real compiled buttons.",
    hint: "In action reviewChange, set reviewStatus = reviewed. You can also use an equivalent typed expression.",
    takeaway: "An action is a small product transition, not arbitrary JavaScript. Next we will stop Publish from running too early.",
    starter: actions, solution: actionSolution,
  },
  {
    id: "rules", title: "Protect a product promise", minutes: "7-9",
    concept: "A cannot rule guards an action, even when the action is invoked directly. An after rule checks its committed outcome. The starter's guard says unless true, so it does not protect anything yet.",
    observe: "Run and click Publish before reviewing: it publishes too early. After fixing the rule, the same click should leave publication unpublished. Then review and publish: it should work.",
    task: "Require reviewStatus to be reviewed before publishChange can run. Keep both buttons and the after rule. Also try the intentional type error below, read its real diagnostic, then restore your code.",
    hint: "Use cannot publishChange unless reviewStatus = reviewed. A boolean equivalent such as not (reviewStatus == \"draft\") is also valid.",
    takeaway: "A guard's refusal is expected behavior, not a compiler error. A type error prevents a build. Browser-side rules protect this interaction; they are not server authorization. This course does not claim that real browser scheduling is deterministic.",
    starter: guard, solution: guardSolution,
    error: guard.replace('set publication = published', 'set publication = 42'),
  },
  {
    id: "components", title: "Reuse a card, keep your words", minutes: "6-8",
    concept: "The approved ReviewCard module owns a section and heading. Its title input varies by use. Its body slot accepts caller-owned structure, so each use supplies different content without copying the component implementation.",
    observe: "Read the module below the editor, then Run. The first card has an input title and one text element in its slot. Predict what a second use needs to be distinct.",
    task: "Add a second ReviewCard with its own ID, a different nonempty title, and different text in its body slot. Keep the first card and the review/publish behavior.",
    hint: "Copy the use ReviewCard block, give the use and text new IDs, and change both its title and body text. Keep the same module import.",
    takeaway: "Components and slots predate the marketing experiment. This is a deliberately small approved module, not arbitrary filesystem access. Course imports are limited to ./review-card.myl.",
    starter: oneCard, solution: twoCards, module: true,
  },
  {
    id: "design", title: "Make a deliberate design change", minutes: "5-7",
    concept: "Strict design tokens and responsive rules become inspectable CSS. They do not ask a model to guess. The actions group should stack at a useful narrow width, and the controls can feel softer with a larger radius.",
    observe: "Run, switch between narrow and wide preview widths, and inspect styles.css. Find radius-control and the media query. A narrow preview is a real smaller iframe viewport.",
    task: "Set radius.control to 16px and make stack actions apply at a breakpoint between 640 and 720 pixels. Keep the rest of the publishing flow.",
    hint: 'Use token radius.control = "16px" and breakpoint compact max 680. The breakpoint name is yours; its target must still be actions.',
    takeaway: "HTML, CSS, and JavaScript shown below are the unmodified files returned by the real compiler. The course packages a separate copy for its isolated preview; it does not pretend a canned preview is execution.",
    starter: styled, solution: styledSolution, module: true,
  },
  {
    id: "remix", title: "Make the desk yours", minutes: "6-9",
    concept: "Now make one small product decision, not a whole app. Start again currently resets the review but forgets publication. Add your own promise to the page and make that action genuinely restart the flow.",
    observe: "Review, publish, then Start again. Which visible status stays wrong? Predict the second value the reset action must change.",
    task: "Add a text element with ID promise inside summary, describing your own publishing promise (at least 12 characters). Make Start again restore draft and unpublished. Keep the review guard, two distinct cards, and visible outcomes. Change the copy or color freely.",
    hint: "Add your promise beside guidance. In action startAgain, set publication = unpublished as well as reviewStatus = draft.",
    takeaway: "You can now judge a small product change in Myelin. Real integrations name bounded abilities; trusted project setup supplies providers, credentials, and authority. Existing dogfood integrations are deterministic mocks, not proven production services. Optional feel/prefer choices must resolve to inspectable accepted data before build; this course does not resolve them or call models.",
    starter: remix, solution: remixSolution, module: true,
  },
];
