export const IMPLEMENTATION_MANIFEST = {
  profile: "myelin-implementation-manifest/1",
  version: "0.1.0",
  packageBuildDigest: "sha256:bf2a4c6baa6a3c37ea46f937f0a2ac18bd4fe257b1b08601ffaf8df72f5e29b4",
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
        "src/resolution/context.ts": "sha256:99f7094c5b4c48630b6899c60b65322991e754fe7a0a58a85594912297209fbe",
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
