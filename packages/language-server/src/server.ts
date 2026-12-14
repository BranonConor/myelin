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

connection.onInitialize(() => ({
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
}));

documents.onDidOpen((event) => publishDiagnostics(event.document));
documents.onDidChangeContent((event) => publishDiagnostics(event.document));
documents.onDidClose((event) => {
  void connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

connection.onCompletion(() => getCompletions());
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
    diagnostics: getDiagnostics(document),
  });
}

documents.listen(connection);
connection.listen();
