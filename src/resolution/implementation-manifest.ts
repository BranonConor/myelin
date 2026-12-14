export const IMPLEMENTATION_MANIFEST = {
  profile: "myelin-implementation-manifest/1",
  version: "0.1.0",
  build: {
    profile: "myelin-build-inputs/1",
    inputs: {
      "package-lock.json": "sha256:b29b4560a7d50f02514152427a1f11afb59ae3dcc1f9a2d7f2a0e0159a7b9f3e",
      "package.json": "sha256:b9763faec64da52c12c4a4c07bf33c4c4f32101029ccc9e64922a503ae31f824",
      "packages/language-server/package.json": "sha256:32150648a4bf1e0b137331c00ecbc107f2e247a68d065d73f46077bbd53fb2a0",
      "packages/language-server/src/features.ts": "sha256:9d59f75cebe6a24752c2468e17f9d4b6efe2ca4ffcce141f3987af326c2c8d68",
      "packages/language-server/src/runtime-server.ts": "sha256:f0e60788e30154d96a1a30b8385a91e9a1d77b7e61b55c81db246ab83b745e9b",
      "packages/language-server/src/server.ts": "sha256:bef5e67b43f9d60db146812a4b9ee736a8b9d29c04f2bca6f245f7a5f56e3143",
      "packages/language-server/tsconfig.json": "sha256:fa433ed6888fe43cfc83dcf2b66322f7d693d4ded9134d48da02b6a0322b00bd",
      "packages/vscode-extension/package.json": "sha256:50e7fca30da787d1a3ec97a3e542b6a12d09e009a5bc29b635d5a6d823f9a78e",
      "packages/vscode-extension/src/extension.ts": "sha256:0161016056369cba9be4099381bef1033888a9301d373266760e3037cf689107",
      "packages/vscode-extension/tsconfig.json": "sha256:d6d34ab0abc8bd13c2fc4a6acb25e7a94a475987139bb3cc965799888a4247e0",
      "scripts/verify-resolution-identities.mjs": "sha256:0b2efb361013e9c340a3ac9e0e8aa85ce0718a4401507a982739eddd3902e545",
      "tsconfig.json": "sha256:5a824bae1c616ba3a7b5a7bb6ddeaa3c26cc0717e452a316c4ec799469be7a82",
    },
    tools: {
      "@vscode/vsce": {
        version: "3.9.2",
        integrity: "sha512-XSxMosEEDO6vLxELAHVkwmhC0qe0ijZni2jB9Rcs8kQsW4lhTDQ/wMzmwFs/buotAWSnpmUp/dRWD2ufG3UYKA==",
      },
      esbuild: {
        version: "0.28.2",
        integrity: "sha512-HKVLS8dvII+xoKW9kmqxbRKrnWEXfJJr/FZhhJmiqIB0e053QNYFqOBouTMO/k5sID4MvCiUCvv8b9M4h32wIA==",
      },
      tsx: {
        version: "4.23.16",
        integrity: "sha512-AdAQF29QXfohymtFo7DAJVTfkiWrfPNVxlfs0vrS9Sly/FZfPBJRG308k51LNHY6lxPCdjIlxKwCGVY2kyqmKA==",
      },
      typescript: {
        version: "5.9.3",
        integrity: "sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw==",
      },
      yauzl: {
        version: "3.4.0",
        integrity: "sha512-jIH9yLR9wqr0wOS0TpBvo/g/2UgZH5qePVbjgRliiF0BYvOZyaBknKsF+x9Iht0O6sqgnB93rCICdOZFecJuDw==",
      },
    },
  },
  implementations: {
    compiler: {
      id: "myelin-compiler",
      artifacts: {
        "src/build.ts": "sha256:b0ca7f8cf9024f68524421b0641ec99601d45ba02d120db263c699257f37a99e",
        "src/compiler.ts": "sha256:be724a338e0833d9580770e63e4e575e1c55f3417123d0810706a1c55a3e9495",
        "src/resolved.ts": "sha256:b80f18cfb4d7e088391f8578f68bced213b04a073443d580fbd182318df536d8",
      },
    },
    checker: {
      id: "myelin-checker",
      artifacts: {
        "src/capability-checker.ts": "sha256:20a414bf2c4105bf4ce343eb833cdbeedb664b879af309b8ebafc9c9b90a148c",
        "src/component-checker.ts": "sha256:020992aba124aa88a0a754c49b98acee6fb257a9ce81900457bb79f7d5500300",
        "src/semantic.ts": "sha256:ee00d543098c3466ea9f7c8e89fbc1e0f5bb1d5682c78d25cd2af02e55487fa0",
        "src/validate.ts": "sha256:e5c73823664d05f0f83caddabb5c5a52f70d4b15db8b7f69d795c4acac86c6ff",
      },
    },
    materializer: {
      id: "myelin-presentation-materializer",
      artifacts: {
        "src/resolution/contracts.ts": "sha256:4c50695ca5e88d99f7f39472679d5d5254ac950b55f6056c0f1d2a230d909558",
        "src/resolution/generation.ts": "sha256:86bddb5c190297e5b193e93f2fe3cf34dbedd9261235bfcbb28b59a16039c8fb",
      },
    },
    contextExtractor: {
      id: "myelin-whole-source-context",
      artifacts: {
        "src/resolution/canonical.ts": "sha256:ed5beee1ce1995fc4b07f69a5e5163babb2373e51bd113d088cf0991de20d9e4",
        "src/resolution/context.ts": "sha256:755c81dd3ac596b5c82ed68081ab57a55aa4e2417dc2eba30a5c17bc01c917fa",
        "src/resolution/identity.ts": "sha256:31217a59d9a830aecf01ee21da2da681e2f72b8b5078ee2976a2776a6642e157",
      },
    },
    targetRuntime: {
      id: "myelin-runtime",
      artifacts: {
        "src/targets/vanilla-component-runtime.ts": "sha256:4c2ae071ad0195daad18540cb0217d3647abf326f4f1d0d9c05eb68e6d7e3fb4",
      },
    },
    targetBackend: {
      id: "myelin-vanilla",
      artifacts: {
        "src/targets/types.ts": "sha256:a6d80dbb910f19012a40228327831bc6c2924a9a9f6d8549460a03c239e77e1b",
        "src/targets/vanilla.ts": "sha256:ca4128c8134d75e269117bbc2de91dcd5f9bc6963257e8bcb3c6a1082a50045b",
      },
    },
  },
} as const;
