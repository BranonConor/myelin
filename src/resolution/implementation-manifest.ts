export const IMPLEMENTATION_MANIFEST = {
  profile: "myelin-implementation-manifest/1",
  version: "0.1.0",
  build: {
    profile: "myelin-build-inputs/1",
    inputs: {
      "package-lock.json": "sha256:b29b4560a7d50f02514152427a1f11afb59ae3dcc1f9a2d7f2a0e0159a7b9f3e",
      "package.json": "sha256:22d5984c94fa69f3b4dd595543be3b9e0aecd93037570abca17284a99f67a5d1",
      "packages/language-server/package.json": "sha256:32150648a4bf1e0b137331c00ecbc107f2e247a68d065d73f46077bbd53fb2a0",
      "packages/language-server/src/features.ts": "sha256:a65b0402af9392f5a078bc768c49c64fb2ac1067dd9b9d8b40797fbc0830800f",
      "packages/language-server/src/runtime-server.ts": "sha256:02f832ac9bfef66f4e783fa581e2033151e0d0923997b07a25eb306db0af98cd",
      "packages/language-server/src/server.ts": "sha256:bef5e67b43f9d60db146812a4b9ee736a8b9d29c04f2bca6f245f7a5f56e3143",
      "packages/language-server/tsconfig.json": "sha256:fa433ed6888fe43cfc83dcf2b66322f7d693d4ded9134d48da02b6a0322b00bd",
      "packages/vscode-extension/package.json": "sha256:cc5c57086022b050155e6ef5a137cd0b8470afcf2316d1a223d5a651f8121619",
      "packages/vscode-extension/language-configuration.json": "sha256:9b3a4b5d20af39a7251d822cc0b8a6ed93210d7be9ad7169fc85bb84b780cd63",
      "packages/vscode-extension/src/extension.ts": "sha256:0161016056369cba9be4099381bef1033888a9301d373266760e3037cf689107",
      "packages/vscode-extension/syntaxes/myelin.tmLanguage.json": "sha256:9ba6233f008a25afc93d0b2a7b00d60e5ae5140f0e68df0636b6f3adb45b68d5",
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
        "src/build.ts": "sha256:168a8c7304c393b40fd3b0f0669d8a35a6ff6eccc7a24ead4891835c6451661e",
        "src/cli.ts": "sha256:b8816cdc69b2e77fa364a0bf4967ff7c6bb765f96dfc14c55bcd59d285e5d487",
        "src/compiler.ts": "sha256:be724a338e0833d9580770e63e4e575e1c55f3417123d0810706a1c55a3e9495",
        "src/formatter.ts": "sha256:37dddca46e7b63cad432f3a4fcd86789719816a1f2abaa48a2eea514f5b5d244",
        "src/parser.ts": "sha256:be7000ff1cf4f5471781fb8c2ef34a62e6b885d99f65e913da1e7f97d347bd09",
        "src/resolved.ts": "sha256:b80f18cfb4d7e088391f8578f68bced213b04a073443d580fbd182318df536d8",
        "src/source-map.ts": "sha256:2f033644561730f761a208cdeb4e2bbe73dc66c8e5417e63e32bc070abd0226d",
        "src/types.ts": "sha256:5c89f924041c08bb8c3f1d13c302df8989b54ad98c3c744aa302a7e34aea37b1",
      },
    },
    checker: {
      id: "myelin-checker",
      artifacts: {
        "src/capability-checker.ts": "sha256:cc787a60b9e55989cfc28a5411f85d970a0120f4263887ef9ef8c3a33780854b",
        "src/component-checker.ts": "sha256:020992aba124aa88a0a754c49b98acee6fb257a9ce81900457bb79f7d5500300",
        "src/config-loader.ts": "sha256:689f815e9fa06fa3bfe54da5c3180ba9300d1750970ad8fbde1422f116d821ea",
        "src/integration-lowering.ts": "sha256:3e729162fb0328c42f433c82ce64ce4f36555963b6689f591d69c928431d8d1c",
        "src/project.ts": "sha256:add8bfa5b7463707964cc8e92524b11367320dae1367f5df2b132188d0a98ad5",
        "src/review/model.ts": "sha256:16cbb0ec50fcb782b399bab3ac31d1c79ed0637092c6267a464ff91b511d9c66",
        "src/semantic.ts": "sha256:ee00d543098c3466ea9f7c8e89fbc1e0f5bb1d5682c78d25cd2af02e55487fa0",
        "src/validate.ts": "sha256:725134ec95c12e1c49d6342b29611763d9f481df6183075758e66adc0a576020",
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
