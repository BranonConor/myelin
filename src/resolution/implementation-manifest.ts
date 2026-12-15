export const IMPLEMENTATION_MANIFEST = {
  profile: "myelin-implementation-manifest/1",
  version: "0.1.0",
  build: {
    profile: "myelin-build-inputs/1",
    inputs: {
      "package-lock.json": "sha256:b29b4560a7d50f02514152427a1f11afb59ae3dcc1f9a2d7f2a0e0159a7b9f3e",
      "package.json": "sha256:22d5984c94fa69f3b4dd595543be3b9e0aecd93037570abca17284a99f67a5d1",
      "packages/language-server/package.json": "sha256:32150648a4bf1e0b137331c00ecbc107f2e247a68d065d73f46077bbd53fb2a0",
      "packages/language-server/src/features.ts": "sha256:b686a08018dd26ca890d85e11ab0a3fdcf4ecbcd98540ca0607576d12de0d46f",
      "packages/language-server/src/runtime-server.ts": "sha256:cd30239fb8a380596e161ca85ddc056f98f0f1c498b3c450fcbbb3c86f70d248",
      "packages/language-server/src/server.ts": "sha256:bef5e67b43f9d60db146812a4b9ee736a8b9d29c04f2bca6f245f7a5f56e3143",
      "packages/language-server/tsconfig.json": "sha256:fa433ed6888fe43cfc83dcf2b66322f7d693d4ded9134d48da02b6a0322b00bd",
      "packages/vscode-extension/package.json": "sha256:b67a4f4c28b40206678938aad8635af2a10489f87ff504f15bc81dd5019fe68c",
      "packages/vscode-extension/language-configuration.json": "sha256:9b3a4b5d20af39a7251d822cc0b8a6ed93210d7be9ad7169fc85bb84b780cd63",
      "packages/vscode-extension/src/extension.ts": "sha256:0161016056369cba9be4099381bef1033888a9301d373266760e3037cf689107",
      "packages/vscode-extension/syntaxes/myelin.tmLanguage.json": "sha256:a97c3c31dc679a775fa6304118a4e2cc7c525de39f0ea3ef0474c77030201573",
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
        "src/build.ts": "sha256:5d0176ff8cb28c7139ada686489028b594478c0b0f39d5b7fd7c3fd5c6b69483",
        "src/cli.ts": "sha256:8c6c0cbf3b9718524c1973827ff366f70302a988ca2fa597eb34ae8feb67f4b0",
        "src/compiler.ts": "sha256:be724a338e0833d9580770e63e4e575e1c55f3417123d0810706a1c55a3e9495",
        "src/formatter.ts": "sha256:37dddca46e7b63cad432f3a4fcd86789719816a1f2abaa48a2eea514f5b5d244",
        "src/index.ts": "sha256:93f2b6f6230547897ac55d23a54d779099cbff72a814c78109de6b2c594f0078",
        "src/language.ts": "sha256:ac843d5442abed2ee9784fd0f5b39a9945043fa56bdf8807ad73ffa3615e646b",
        "src/migration.ts": "sha256:2555970baf81c767e365ee1a48eee8e141c094977967f04ad424e18304c5fd8f",
        "src/parser.ts": "sha256:2d4c47565a3d27293277bb6e4227c0b5036678888e823e543f42f61123d7951f",
        "src/resolved.ts": "sha256:b80f18cfb4d7e088391f8578f68bced213b04a073443d580fbd182318df536d8",
        "src/source-map.ts": "sha256:d16f622ef907a9fe51280186c46d295975f9a9293a9a2f9f90bef747abee5815",
        "src/trace-equivalence.ts": "sha256:5da2c7c7d7ab984699e7531b10de8aacafb846318a2db872a12e8bc604e0602c",
        "src/types.ts": "sha256:76329de86f6b6dd8f23a1322fea0ea2dcec20e7f8ccc255edd0b30b7be6380ca",
      },
    },
    checker: {
      id: "myelin-checker",
      artifacts: {
        "src/capability-checker.ts": "sha256:9248c7eb5e7c2a7e9846e2ca5d369d3e9903432f7824cad754f338df0e9f2e0e",
        "src/component-checker.ts": "sha256:c26ac08c4c046b715c2868863c9f2ec8c58c5e3562597c6cd217b0b373d9d7e9",
        "src/config-loader.ts": "sha256:689f815e9fa06fa3bfe54da5c3180ba9300d1750970ad8fbde1422f116d821ea",
        "src/integration-lowering.ts": "sha256:7ecab5e15f9283592bb2f4044449552f163e964c0cb8153d465da0b7ed4a6d7e",
        "src/project.ts": "sha256:9249899325e440367da9d24d5fb18461bd8b2ce929910bb0463366d4488aac37",
        "src/product-lowering.ts": "sha256:5094c43f3bd279fea692c990fc93be773af7544cae93d559df03d65799f41a37",
        "src/review/model.ts": "sha256:70e875448fc4c87350b674f61baf0a0b580e284fb6230785f4163f0bc1a6c1d3",
        "src/review/web.ts": "sha256:84bb99d2b00b58614e6278ea0bd822a4a6647944eb90736ff2522069889a3d3b",
        "src/semantic.ts": "sha256:ee00d543098c3466ea9f7c8e89fbc1e0f5bb1d5682c78d25cd2af02e55487fa0",
        "src/validate.ts": "sha256:16eda3fbe18c27b46fda75ebff498a886c1add1e9cb94c5fa8c0a1c40b23dc04",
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
        "src/targets/vanilla-component-runtime.ts": "sha256:7cbcae74294c21d576b25276cd478a8168688f655e2a15625f76bfe911600359",
      },
    },
    targetBackend: {
      id: "myelin-vanilla",
      artifacts: {
        "src/targets/types.ts": "sha256:a6d80dbb910f19012a40228327831bc6c2924a9a9f6d8549460a03c239e77e1b",
        "src/targets/vanilla.ts": "sha256:4abfe02f29333b3e456d2ef1e9fcd3c49be8141c5b3ce0ff46c557f75d89acb6",
      },
    },
  },
} as const;
