import type { MyelinConfig } from "../../src/config.js";

export const slice2ProjectId = "12345678-9abc-def0-1234-56789abcdef0";

export const slice2Source = `app "Slice Two"
  feel "calm editorial palette" id palette
  prefer typography "readable serif" id typography
  structure
    screen home
      heading title "Hello"
`;

export function slice2Config(
  dependencies: Record<string, string[]> = {},
): MyelinConfig {
  return {
    languageVersion: "0.5",
    entries: ["app.myl"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
    resolution: {
      artifactVersion: 2,
      projectId: slice2ProjectId,
      dependencies,
      identityRegistry: {
        profile: "myelin-intent-registry/1",
        projectId: slice2ProjectId,
        entries: [
          { authoredId: "palette", status: "active", predecessors: [] },
          { authoredId: "typography", status: "active", predecessors: [] },
        ],
      },
      provider: { adapter: "mock" },
      harness: { mode: "cli" },
    },
  };
}
