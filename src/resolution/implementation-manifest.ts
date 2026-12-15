export const IMPLEMENTATION_MANIFEST = {
  profile: "myelin-implementation-manifest/1",
  version: "0.1.0",
  build: {
    profile: "myelin-build-inputs/1",
    inputs: {
      "package-lock.json": "sha256:f3c254d01111e5364d193b5486c9dcd309bb919c1d9cdd8757f03722ff4d2e9e",
      "package.json": "sha256:84cf06ca79ac82eb585b3eaefbc644c3cb96dc1bd5da08a861f065d3ae03efe0",
      "packages/language-server/package.json": "sha256:32150648a4bf1e0b137331c00ecbc107f2e247a68d065d73f46077bbd53fb2a0",
      "packages/language-server/src/features.ts": "sha256:842c8cb9ffe9e5de53081e7493bacc9df7081c7d3e229d54dfeb295ee2b756a1",
      "packages/language-server/src/runtime-server.ts": "sha256:0b0478240bf4b6820d6a0e3608d36c7b2ff5186ec1619b224d64e092a26efc5d",
      "packages/language-server/src/server.ts": "sha256:bef5e67b43f9d60db146812a4b9ee736a8b9d29c04f2bca6f245f7a5f56e3143",
      "packages/language-server/tsconfig.json": "sha256:fa433ed6888fe43cfc83dcf2b66322f7d693d4ded9134d48da02b6a0322b00bd",
      "packages/vscode-extension/package.json": "sha256:961bb6ed8da50ca7abe5044fec2dda4d785212e023ba61dcd3daedc136be709c",
      "packages/vscode-extension/language-configuration.json": "sha256:9b3a4b5d20af39a7251d822cc0b8a6ed93210d7be9ad7169fc85bb84b780cd63",
      "packages/vscode-extension/src/extension.ts": "sha256:0161016056369cba9be4099381bef1033888a9301d373266760e3037cf689107",
      "packages/vscode-extension/syntaxes/myelin.tmLanguage.json": "sha256:42c50ac2bacb35f28b11523ff0fff1f21586c9ef718d1cfd34c0bccb096c3ff8",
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
        "src/build.ts": "sha256:1117c75cd979e8b37aa26adcb4b05051510315329d422f7a5b584b8c245c7959",
        "src/cli.ts": "sha256:6d77783bc59c40cf5559477946fdbcd1af417ff3169c1d5f0924581ceb970c56",
        "src/compiler.ts": "sha256:be724a338e0833d9580770e63e4e575e1c55f3417123d0810706a1c55a3e9495",
        "src/formatter.ts": "sha256:37dddca46e7b63cad432f3a4fcd86789719816a1f2abaa48a2eea514f5b5d244",
        "src/index.ts": "sha256:0d555046d260da5dfdf2850c53eecae509db8961ee786c01c8f937317a55675c",
        "src/language.ts": "sha256:6ded1f95087928be9a02f8689b19ac058452280484b39972828be57189bd6663",
        "src/migration.ts": "sha256:2555970baf81c767e365ee1a48eee8e141c094977967f04ad424e18304c5fd8f",
        "src/parser.ts": "sha256:77f20a20a52a3e1e509fdee9df687bd2ca145710ffa6d0e51de5b2cce935cc86",
        "src/resolution/acceptance.ts": "sha256:6c300865a537ef85077bf7d84b0b83b8ae9d17d6e1781f5f473f9ab18a9f4daa",
        "src/resolved.ts": "sha256:920b7f6f6f61341af0ac9561f2dc7b151b0b3577c9ef4b87909addfd1451068b",
        "src/source-map.ts": "sha256:03d1bd9856fc4f30a3737b3eb0eafa75fff8caefec86b8cc2eae02687a61c4c6",
        "src/trace-equivalence.ts": "sha256:ed71537a32eeca7f4896d48bd21d32a24aec3686ef04638d33874226a98430e6",
        "src/types.ts": "sha256:08bb40ef7e9e944228d503ab3b473b6f2a589f0acc9519f148abedc89f08e9ff",
      },
    },
    checker: {
      id: "myelin-checker",
      artifacts: {
        "src/capability-checker.ts": "sha256:9248c7eb5e7c2a7e9846e2ca5d369d3e9903432f7824cad754f338df0e9f2e0e",
        "src/component-checker.ts": "sha256:7c2c209a69d9aeafcfeecb902ffa623f6fe183e9752f90ffb0658c888069d6b5",
        "src/config-loader.ts": "sha256:5263439742242f739d0d8c856196dfc0b97c59ae63de3bf3669af89f468b238b",
        "src/integration-lowering.ts": "sha256:7ecab5e15f9283592bb2f4044449552f163e964c0cb8153d465da0b7ed4a6d7e",
        "src/project.ts": "sha256:9249899325e440367da9d24d5fb18461bd8b2ce929910bb0463366d4488aac37",
        "src/product-lowering.ts": "sha256:0a329e6b196d5493b2db5eeff2c7295b3a3be3bc6c577fdc4ce2b20fb07e8598",
        "src/resolution/acceptance.ts": "sha256:6c300865a537ef85077bf7d84b0b83b8ae9d17d6e1781f5f473f9ab18a9f4daa",
        "src/resolution/artifact.ts": "sha256:80f21744e452f810423ffcfaaafe765ef4f8ddabd864229a292c68a81b5cab28",
        "src/resolution/inspect.ts": "sha256:ce2533c4bec0fb5ff1a044fed234635b495dec7dc1f2137fea78318f9e9aa95b",
        "src/resolution/trust.ts": "sha256:b98f88809bd4948f116b129495d52576a9e4c8b6b5c0cace468be0313bbce97b",
        "src/review/model.ts": "sha256:6668c4681e37e3f638357d08c351228c25c414fdb27d9f61af8f24ef25a68b66",
        "src/review/web.ts": "sha256:6aa647c8c5560227e73de91e29c8b3c7363705d3758f2bb0c952d812e1b51ab0",
        "src/semantic.ts": "sha256:ee00d543098c3466ea9f7c8e89fbc1e0f5bb1d5682c78d25cd2af02e55487fa0",
        "src/validate.ts": "sha256:78e703bf6557f2dc00021c3c3c622547c9872ed734233826e73c6481379c14f5",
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
        "src/targets/vanilla-component-runtime.ts": "sha256:8440194717647457332d965f5e54cdf8bca2bb680b1347b4006f29b9aaca11bb",
      },
    },
    targetBackend: {
      id: "myelin-vanilla",
      artifacts: {
        "src/targets/types.ts": "sha256:a6d80dbb910f19012a40228327831bc6c2924a9a9f6d8549460a03c239e77e1b",
        "src/targets/vanilla-prerender.ts": "sha256:52071d9a68ae02edf19f3715d2f7525e739b2b1c81dfd205591e0799aaa667fb",
        "src/targets/vanilla.ts": "sha256:ddc83d641b0aa33ba68b1b166a34891df16088acbe04025552efc298c3c377d7",
      },
    },
  },
} as const;
