import {
  createConnection,
  ProposedFeatures,
  TextDocumentSyncKind,
  TextDocuments,
} from "vscode-languageserver/node.js";
import { TextDocument } from "vscode-languageserver-textdocument";
import {
  getCompletions,
  getDiagnostics,
  getFormattingEdits,
  getHover,
} from "./features.js";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
let languageVersion: "0.1" | "0.2" | "0.3" | "0.4" = "0.1";

connection.onInitialize((params) => {
  const selected = (params.initializationOptions as { languageVersion?: string } | undefined)?.languageVersion;
  if (selected === "0.2" || selected === "0.3" || selected === "0.4") languageVersion = selected;
  return {
    capabilities: {
    textDocumentSync: TextDocumentSyncKind.Incremental,
    completionProvider: {
      resolveProvider: false,
      triggerCharacters: [" "],
    },
    hoverProvider: true,
    documentFormattingProvider: true,
  },
    serverInfo: {
      name: "Myelin Language Server",
      version: "0.1.0",
    },
  };
});

documents.onDidOpen((event) => publishDiagnostics(event.document));
documents.onDidChangeContent((event) => publishDiagnostics(event.document));
documents.onDidClose((event) => {
  void connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

connection.onCompletion((params) => {
  const document = documents.get(params.textDocument.uri);
  return getCompletions(document, params.position, languageVersion);
});
connection.onHover((params) => {
  const document = documents.get(params.textDocument.uri);
  return document ? getHover(document, params.position) : null;
});
connection.onDocumentFormatting((params) => {
  const document = documents.get(params.textDocument.uri);
  return document ? getFormattingEdits(document) : [];
});

function publishDiagnostics(document: TextDocument): void {
  void connection.sendDiagnostics({
    uri: document.uri,
    version: document.version,
    diagnostics: getDiagnostics(document, languageVersion),
  });
}

documents.listen(connection);
connection.listen();
