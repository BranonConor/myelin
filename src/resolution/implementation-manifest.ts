export const IMPLEMENTATION_MANIFEST = {
  profile: "myelin-implementation-manifest/1",
  version: "0.1.0",
  build: {
    profile: "myelin-build-inputs/1",
    inputs: {
      "package-lock.json": "sha256:dac6c4841c684453b121d40633ba42da3f08b9e7ef94e66328af0c9d92c7564f",
      "package.json": "sha256:214b0377d58e4e4dc67b862b3e90da7f61bc38d875ca0ad9ced5cfc0dfe2a3ce",
      "packages/language-server/package.json": "sha256:32150648a4bf1e0b137331c00ecbc107f2e247a68d065d73f46077bbd53fb2a0",
      "packages/language-server/src/features.ts": "sha256:0d43249bb540dc6355b588b33d650216cc67c143c1acf742becc89985b73827b",
      "packages/language-server/src/runtime-server.ts": "sha256:31abe1b247ff38a4d3d01a2c1221106c19c70bbc307bca6087b7afc202180f39",
      "packages/language-server/src/server.ts": "sha256:bef5e67b43f9d60db146812a4b9ee736a8b9d29c04f2bca6f245f7a5f56e3143",
      "packages/language-server/tsconfig.json": "sha256:fa433ed6888fe43cfc83dcf2b66322f7d693d4ded9134d48da02b6a0322b00bd",
      "packages/vscode-extension/package.json": "sha256:4082f596ad3fffb95f121ff94ef2e0ce689ca90261848f25a1cd989a0c12af40",
      "packages/vscode-extension/language-configuration.json": "sha256:9b3a4b5d20af39a7251d822cc0b8a6ed93210d7be9ad7169fc85bb84b780cd63",
      "packages/vscode-extension/src/extension.ts": "sha256:0161016056369cba9be4099381bef1033888a9301d373266760e3037cf689107",
      "packages/vscode-extension/syntaxes/myelin.tmLanguage.json": "sha256:7ed9fdc46e6fe2a62299c2455164a4214704653702f0223c277c3728b3f9cd7a",
      "packages/vscode-extension/tsconfig.json": "sha256:d6d34ab0abc8bd13c2fc4a6acb25e7a94a475987139bb3cc965799888a4247e0",
      "scripts/verify-compiled-executables.mjs": "sha256:e47fb974adfa3573db0019b2a4a1d8849faef3e8ab8ece7734a29b0b92a2556a",
      "scripts/verify-resolution-identities.mjs": "sha256:8c9a33bff73a441aa925495afceab083b869afa727cc6e2cc2a5ee1da9e3cb98",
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
        "src/build.ts": "sha256:d691b9ac8e30a985ebb3179429098ed68146480485a6144089f3d34e6aeb0f8e",
        "src/cli.ts": "sha256:ee991ac0f40a53651123a7a62bc699280a9e0c90dc8d62ff11a2717837f72f7d",
        "src/compiler.ts": "sha256:be724a338e0833d9580770e63e4e575e1c55f3417123d0810706a1c55a3e9495",
        "src/formatter.ts": "sha256:37dddca46e7b63cad432f3a4fcd86789719816a1f2abaa48a2eea514f5b5d244",
        "src/index.ts": "sha256:4af1802c638c0850d3ad6eba685ad302e4619beb70ecd0294ec8cc23f6ecc675",
        "src/language.ts": "sha256:99fe4569d18b330c01b5c8a95bcab66f94ba3aaff0bbd5f93067c7f129479fd4",
        "src/migration.ts": "sha256:2555970baf81c767e365ee1a48eee8e141c094977967f04ad424e18304c5fd8f",
        "src/parser.ts": "sha256:00ded9a8d27167a7750468c76959075efdd0b08b15e733a0cf1b17ed52a1cdc2",
        "src/presentation-attachments.ts": "sha256:6d03ab8a7564b68987d8a39a38d4ee9c84c3c81355322d5944fcf3e8f3123061",
        "src/resolution/acceptance.ts": "sha256:0814ce7c59c10d6b02fd597666020f5d759d7b9a7cfb5227c2694108c59a3d1c",
        "src/resolved.ts": "sha256:920b7f6f6f61341af0ac9561f2dc7b151b0b3577c9ef4b87909addfd1451068b",
        "src/source-map.ts": "sha256:9f5c209d8104b2c974366b4093ee6f4653aefe6ea2a5fd36726139856769841d",
        "src/trace-equivalence.ts": "sha256:17aa10f9ebc04f55b1a02c28d90c351a69ff7f6a5166e3ca2fd51837d541d611",
        "src/types.ts": "sha256:4db48bec111853e2dc044a322a2414ea9b91778efb6ba0fd834a1405492ebb0d",
      },
    },
    checker: {
      id: "myelin-checker",
      artifacts: {
        "src/capability-checker.ts": "sha256:93bf93866ee391673dab83e3c89db84cc033b32f16b51ccc1834b0302e6b5a55",
        "src/component-checker.ts": "sha256:612374a91e4ff79fbb2135c3b7773802294b8af4d736564aee05322a1180f57d",
        "src/config-loader.ts": "sha256:e00c820df3fa1edd8aaf32c51817f368883e66dd2ed87fa51e98e777af5a9f43",
        "src/config.ts": "sha256:2100ac9e639c78c19bceecc88eb4f5c6573af528c6d05c22b03a08b2a2d643fa",
        "src/integration-lowering.ts": "sha256:fa3d5f8b9d676ba7afe6d1f958aaca077b6e184264b675615a0850c0278003b0",
        "src/project.ts": "sha256:d696cb6a47acfaf1a09219e769e639e926afbae1415ef804cd4e005ea8247e09",
        "src/product-lowering.ts": "sha256:3aa9fd0120ac91160ed66bbc91d78d548d91695a6d3cd688e0a0af5b6ab74b4c",
        "src/resolution/acceptance.ts": "sha256:0814ce7c59c10d6b02fd597666020f5d759d7b9a7cfb5227c2694108c59a3d1c",
        "src/resolution/artifact.ts": "sha256:80f21744e452f810423ffcfaaafe765ef4f8ddabd864229a292c68a81b5cab28",
        "src/resolution/inspect.ts": "sha256:ce2533c4bec0fb5ff1a044fed234635b495dec7dc1f2137fea78318f9e9aa95b",
        "src/resolution/trust.ts": "sha256:b98f88809bd4948f116b129495d52576a9e4c8b6b5c0cace468be0313bbce97b",
        "src/review/model.ts": "sha256:4254ab12f609b61084c953ea52eaab24a2011c95c79078fd1485719e5a7371b8",
        "src/review/web.ts": "sha256:ec90bf03e5711be38390ec669d7bd6878b7b919cb60454fbad80fa1e463c7075",
        "src/semantic.ts": "sha256:ee00d543098c3466ea9f7c8e89fbc1e0f5bb1d5682c78d25cd2af02e55487fa0",
        "src/validate.ts": "sha256:cfdfe445349ef8c451b535584c29cecd7985b6e19437b55a8ad994fd38123c26",
      },
    },
    materializer: {
      id: "myelin-presentation-materializer",
      artifacts: {
        "src/resolution/contracts.ts": "sha256:2505bdb04d37a661f3f1722b6229043ac7906bdd32ca02ecf005ff2512b354d8",
        "src/resolution/generation.ts": "sha256:44e6c1663576c691374c16ffa1948399862435383a26758962598d1467e7ca00",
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
        "src/presentation-attachments.ts": "sha256:6d03ab8a7564b68987d8a39a38d4ee9c84c3c81355322d5944fcf3e8f3123061",
        "src/targets/vanilla-component-runtime.ts": "sha256:94c308e01fa4929da129c67f9b6a93228244399cf3107d3301a725b368ec19a9",
      },
    },
    targetBackend: {
      id: "myelin-vanilla",
      artifacts: {
        "src/targets/types.ts": "sha256:7759f06905a2a16d9ad65977524c5615904cad1646fe36c1d7e4d8d2e962eb9a",
        "src/targets/vanilla-prerender.ts": "sha256:d682baccc79a5db16c0f03f7deb325bea2c5fac02059f263960ec014d3cc2b73",
        "src/targets/vanilla.ts": "sha256:985dbf6627c166e21e1e7a5d823224be996865f6f01076651feb0a3b738edeec",
      },
    },
  },
} as const;
