export const IMPLEMENTATION_MANIFEST = {
  profile: "myelin-implementation-manifest/1",
  version: "0.1.0",
  build: {
    profile: "myelin-build-inputs/1",
    inputs: {
      "package-lock.json": "sha256:b29b4560a7d50f02514152427a1f11afb59ae3dcc1f9a2d7f2a0e0159a7b9f3e",
      "package.json": "sha256:9fca861dedb8dfd134fbbe9f6a8e041af460ee5f9ea90e01bbb7db8779413cc7",
      "packages/language-server/package.json": "sha256:32150648a4bf1e0b137331c00ecbc107f2e247a68d065d73f46077bbd53fb2a0",
      "packages/language-server/src/features.ts": "sha256:f33cb656432b3be68d982087b1cd1b0f2c5b00d21b2ab6dd5fcff71847c0670f",
      "packages/language-server/src/runtime-server.ts": "sha256:0b0478240bf4b6820d6a0e3608d36c7b2ff5186ec1619b224d64e092a26efc5d",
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
        "src/build.ts": "sha256:1117c75cd979e8b37aa26adcb4b05051510315329d422f7a5b584b8c245c7959",
        "src/cli.ts": "sha256:19ec32ccb2fcb9a8090548dee4999bdc7152bcc7adb3e0b47920617b0f049928",
        "src/compiler.ts": "sha256:be724a338e0833d9580770e63e4e575e1c55f3417123d0810706a1c55a3e9495",
        "src/formatter.ts": "sha256:37dddca46e7b63cad432f3a4fcd86789719816a1f2abaa48a2eea514f5b5d244",
        "src/index.ts": "sha256:0d555046d260da5dfdf2850c53eecae509db8961ee786c01c8f937317a55675c",
        "src/language.ts": "sha256:ac843d5442abed2ee9784fd0f5b39a9945043fa56bdf8807ad73ffa3615e646b",
        "src/migration.ts": "sha256:2555970baf81c767e365ee1a48eee8e141c094977967f04ad424e18304c5fd8f",
        "src/parser.ts": "sha256:2d4c47565a3d27293277bb6e4227c0b5036678888e823e543f42f61123d7951f",
        "src/resolution/acceptance.ts": "sha256:e6bb7ed370a3ad730b01d2425b80fd8c0eec3fd516f2c8fbfb12ec386dd69353",
        "src/resolved.ts": "sha256:920b7f6f6f61341af0ac9561f2dc7b151b0b3577c9ef4b87909addfd1451068b",
        "src/source-map.ts": "sha256:b8992ff9e3e079edbb0fd8f3417bb9c6fb1561e907383b7a0fb92740e08299eb",
        "src/trace-equivalence.ts": "sha256:0009f794a861a85aa1cd1b31ddd23c596e067da91f96e7b3bb08881278a039e4",
        "src/types.ts": "sha256:5b217dbd226438ac760870e1bd337d68f6c5fc2caa93fc9d2b07644582b84bb0",
      },
    },
    checker: {
      id: "myelin-checker",
      artifacts: {
        "src/capability-checker.ts": "sha256:9248c7eb5e7c2a7e9846e2ca5d369d3e9903432f7824cad754f338df0e9f2e0e",
        "src/component-checker.ts": "sha256:c26ac08c4c046b715c2868863c9f2ec8c58c5e3562597c6cd217b0b373d9d7e9",
        "src/config-loader.ts": "sha256:9af56976c8c780f73f5241a8d632fd28023cbe54772be3bac6d4d872fc7c9815",
        "src/integration-lowering.ts": "sha256:7ecab5e15f9283592bb2f4044449552f163e964c0cb8153d465da0b7ed4a6d7e",
        "src/project.ts": "sha256:9249899325e440367da9d24d5fb18461bd8b2ce929910bb0463366d4488aac37",
        "src/product-lowering.ts": "sha256:0a329e6b196d5493b2db5eeff2c7295b3a3be3bc6c577fdc4ce2b20fb07e8598",
        "src/resolution/acceptance.ts": "sha256:e6bb7ed370a3ad730b01d2425b80fd8c0eec3fd516f2c8fbfb12ec386dd69353",
        "src/resolution/artifact.ts": "sha256:80f21744e452f810423ffcfaaafe765ef4f8ddabd864229a292c68a81b5cab28",
        "src/resolution/inspect.ts": "sha256:22e5528f10388e5798a3119974b1f2d84b870011e8f29c769bf400850649ecfe",
        "src/resolution/trust.ts": "sha256:65672bc259fa9c6e96ff3a8f0f28bcdc218e049f4b8166466043d1207f23edcd",
        "src/review/model.ts": "sha256:594849b51ba5687cbdf3b248f1871672529882c26fb01e03b8981028bded36f4",
        "src/review/web.ts": "sha256:2bcbba104d80d5c8247564d5218ea48180d93b5c7315a801a112e25eb4b80b74",
        "src/semantic.ts": "sha256:ee00d543098c3466ea9f7c8e89fbc1e0f5bb1d5682c78d25cd2af02e55487fa0",
        "src/validate.ts": "sha256:16eda3fbe18c27b46fda75ebff498a886c1add1e9cb94c5fa8c0a1c40b23dc04",
      },
    },
    materializer: {
      id: "myelin-presentation-materializer",
      artifacts: {
        "src/resolution/contracts.ts": "sha256:2505bdb04d37a661f3f1722b6229043ac7906bdd32ca02ecf005ff2512b354d8",
        "src/resolution/generation.ts": "sha256:86bddb5c190297e5b193e93f2fe3cf34dbedd9261235bfcbb28b59a16039c8fb",
      },
    },
    contextExtractor: {
      id: "myelin-whole-source-context",
      artifacts: {
        "src/resolution/canonical.ts": "sha256:ed5beee1ce1995fc4b07f69a5e5163babb2373e51bd113d088cf0991de20d9e4",
        "src/resolution/context.ts": "sha256:6cfaba6216fc79dd0a0fbef9c84d6f5ea94ec8f1f1e6dcec7a0e9aa15b6fbf8c",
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
        "src/targets/vanilla.ts": "sha256:eb28776686ccf7e2c3351cd34ef4b8d9e3d3b9770308a54d1693e3b213503931",
      },
    },
  },
} as const;
