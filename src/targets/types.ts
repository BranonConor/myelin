import type { TargetConfig } from "../config.js";
import type { CapabilityManifest } from "../capability-checker.js";
import type { ResolvedMyelin } from "../types.js";
import type { PresentationAttachmentManifest } from "../presentation-attachments.js";
import type { AssetManifest } from "../assets.js";

export interface GeneratedFile {
  path: string;
  content: string;
  bytes?: Uint8Array;
}

export interface TargetBackend<TConfig extends TargetConfig = TargetConfig> {
  readonly type: TConfig["type"];
  generate(
    program: ResolvedMyelin,
    config: TConfig,
    capabilityManifest?: CapabilityManifest,
    presentationManifest?: PresentationAttachmentManifest,
    assetManifest?: AssetManifest,
  ): GeneratedFile[];
}
