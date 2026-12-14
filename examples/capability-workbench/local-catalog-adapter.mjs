export const catalogAdapter = {
  id: "example.catalog.mock",
  version: "1.0.0",
  targets: ["vanilla"],
  invoke(request, complete) {
    if (request.operation !== "read") {
      complete({ kind: "failure", case: "denied" });
      return;
    }
    complete({ kind: "success", value: { found: request.input?.id === "product-1" } });
  },
};
