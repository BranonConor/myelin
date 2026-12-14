import path from "node:path";
import {
  createConnection,
  ProposedFeatures,
  TextDocumentSyncKind,
  TextDocuments,
} from "vscode-languageserver/node.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findConfig, loadConfig, type LanguageVersion, type MyelinConfig } from "myelin";
import { TextDocument } from "vscode-languageserver-textdocument";
import {
  getCompletions,
  getDefinition,
  getDiagnostics,
  getFormattingEdits,
  getHover,
  getProjectCompletions,
  getProjectDiagnostics,
  getResolutionCodeLenses,
  getReferences,
} from "./features.js";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
let languageVersion: LanguageVersion = "0.1";
let projectConfig: MyelinConfig | undefined;
let projectRoot: string | undefined;
let projectEntry: string | undefined;

connection.onInitialize(async (params) => {
  const selected = (params.initializationOptions as { languageVersion?: string } | undefined)?.languageVersion;
  if (selected === "0.2" || selected === "0.3" || selected === "0.4" || selected === "0.5" || selected === "0.6") languageVersion = selected;
  projectRoot = params.rootUri ? fileURLToPath(params.rootUri) : params.rootPath ?? undefined;
  if (projectRoot) {
    const configFile = await findConfig(projectRoot);
    if (configFile) {
      const config = await loadConfig(configFile);
      projectConfig = config;
      languageVersion = config.languageVersion ?? languageVersion;
      projectEntry = config.entries[0];
    }
  }
  return {
    capabilities: {
    textDocumentSync: TextDocumentSyncKind.Incremental,
    completionProvider: {
      resolveProvider: false,
      triggerCharacters: [" "],
    },
    hoverProvider: true,
    definitionProvider: true,
    referencesProvider: true,
    codeLensProvider: { resolveProvider: false },
    documentFormattingProvider: true,
  },
    serverInfo: {
      name: "Myelin Language Server",
      version: "0.1.0",
    },
  };
});

documents.onDidOpen((event) => void publishDiagnostics(event.document));
documents.onDidChangeContent((event) => void publishDiagnostics(event.document));
documents.onDidClose((event) => {
  void connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

connection.onCompletion(async (params) => {
  const document = documents.get(params.textDocument.uri);
  if (!document) return getCompletions();
  return projectRoot && projectEntry
    ? getProjectCompletions(document, params.position, projectEntry, projectRoot, languageVersion)
    : getCompletions(document, params.position, languageVersion);
});
connection.onHover((params) => {
  const document = documents.get(params.textDocument.uri);
  return document ? getHover(document, params.position, languageVersion) : null;
});
connection.onDocumentFormatting((params) => {
  const document = documents.get(params.textDocument.uri);
  return document ? getFormattingEdits(document, languageVersion) : [];
});
connection.onDefinition((params) => {
  const document = documents.get(params.textDocument.uri);
  return document && projectRoot && projectEntry
    ? getDefinition(document, params.position, projectEntry, projectRoot, languageVersion)
    : [];
});
connection.onReferences((params) => {
  const document = documents.get(params.textDocument.uri);
  return document && projectRoot && projectEntry
    ? getReferences(document, params.position, projectEntry, projectRoot, languageVersion)
    : [];
});
connection.onCodeLens(() =>
  projectRoot && projectEntry && projectConfig
    ? getResolutionCodeLenses(projectEntry, projectRoot, projectConfig)
    : []);

async function publishDiagnostics(document: TextDocument): Promise<void> {
  if (projectRoot && projectEntry) {
    const sources = languageVersion === "0.5" || languageVersion === "0.6" ? new Map(documents.all().map((buffer) =>
      [path.relative(projectRoot!, fileURLToPath(buffer.uri)).split(path.sep).join("/"), buffer.getText()])) : undefined;
    const diagnostics = await getProjectDiagnostics(projectEntry, projectRoot, languageVersion, projectConfig, sources);
    for (const [file, entries] of diagnostics) {
      void connection.sendDiagnostics({
        uri: pathToFileURL(path.resolve(projectRoot, file)).href,
        diagnostics: entries,
      });
    }
    void connection.sendDiagnostics({
      uri: document.uri,
      version: document.version,
      diagnostics: languageVersion === "0.5" || languageVersion === "0.6"
        ? diagnostics.get(path.relative(projectRoot, fileURLToPath(document.uri)).split(path.sep).join("/")) ?? getDiagnostics(document, languageVersion)
        : getDiagnostics(document, languageVersion),
    });
    return;
  }
  void connection.sendDiagnostics({
    uri: document.uri,
    version: document.version,
    diagnostics: getDiagnostics(document, languageVersion),
  });
}

documents.listen(connection);
connection.listen();
