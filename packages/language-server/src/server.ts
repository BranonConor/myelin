import { getResolutionToolchainImplementationIdentities } from "myelin";

if (process.argv.includes("--resolution-implementation-identities")) {
  process.stdout.write(`${JSON.stringify(getResolutionToolchainImplementationIdentities())}\n`);
} else {
  void import("./runtime-server.js");
}
