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
  getProjectHover,
  getProjectCompletions,
  getProjectDiagnostics,
  getResolutionCodeLenses,
  getReferences,
  getRenameEdits,
} from "./features.js";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
let languageVersion: LanguageVersion = "0.1";
let projectConfig: MyelinConfig | undefined;
let projectRoot: string | undefined;
let projectEntry: string | undefined;

connection.onInitialize(async (params) => {
  const selected = (params.initializationOptions as { languageVersion?: string } | undefined)?.languageVersion;
  if (selected === "0.2" || selected === "0.3" || selected === "0.4" || selected === "0.5" || selected === "0.6" || selected === "0.7" || selected === "0.8") languageVersion = selected;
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
    renameProvider: true,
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
  const context = await contextForDocument(document);
  const sources = context ? projectSources(context.root) : undefined;
  return context
    ? getProjectCompletions(document, params.position, context.entry, context.root, context.version, context.config, sources)
    : getCompletions(document, params.position, languageVersion);
});
connection.onHover(async (params) => {
  const document = documents.get(params.textDocument.uri);
  const context = document ? await contextForDocument(document) : undefined;
  const sources = context ? projectSources(context.root) : undefined;
  return document
    ? context
      ? getProjectHover(document, params.position, context.entry, context.root, context.version, context.config, sources)
      : getHover(document, params.position, languageVersion)
    : null;
});
connection.onDocumentFormatting((params) => {
  const document = documents.get(params.textDocument.uri);
  return document ? getFormattingEdits(document, languageVersion) : [];
});
connection.onDefinition(async (params) => {
  const document = documents.get(params.textDocument.uri);
  const context = document ? await contextForDocument(document) : undefined;
  const sources = context ? projectSources(context.root) : undefined;
  return document && context
    ? getDefinition(document, params.position, context.entry, context.root, context.version, sources)
    : [];
});
connection.onReferences(async (params) => {
  const document = documents.get(params.textDocument.uri);
  const context = document ? await contextForDocument(document) : undefined;
  const sources = context ? projectSources(context.root) : undefined;
  return document && context
    ? getReferences(document, params.position, context.entry, context.root, context.version, sources)
    : [];
});
connection.onRenameRequest(async (params) => {
  const document = documents.get(params.textDocument.uri);
  const context = document ? await contextForDocument(document) : undefined;
  const sources = context ? projectSources(context.root) : undefined;
  return document && context
    ? getRenameEdits(document, params.position, params.newName, context.entry, context.root, context.version, sources)
    : null;
});
connection.onCodeLens(() =>
  projectRoot && projectEntry && projectConfig
    ? getResolutionCodeLenses(projectEntry, projectRoot, projectConfig)
    : []);

async function publishDiagnostics(document: TextDocument): Promise<void> {
  const context = await contextForDocument(document);
  if (context) {
    const sources = projectSources(context.root);
    const diagnostics = await getProjectDiagnostics(context.entry, context.root, context.version, context.config, sources);
    for (const [file, entries] of diagnostics) {
      void connection.sendDiagnostics({
        uri: pathToFileURL(path.resolve(context.root, file)).href,
        diagnostics: entries,
      });
    }

    void connection.sendDiagnostics({
      uri: document.uri,
      version: document.version,
      diagnostics: context.version === "0.5" || context.version === "0.6" || context.version === "0.7"
        ? diagnostics.get(path.relative(context.root, fileURLToPath(document.uri)).split(path.sep).join("/")) ?? getDiagnostics(document, context.version)
        : getDiagnostics(document, context.version),
    });
    return;
  }

  void connection.sendDiagnostics({
    uri: document.uri,
    version: document.version,
    diagnostics: getDiagnostics(document, languageVersion),
  });
}

function projectSources(root: string): Map<string, string> {
  return new Map(documents.all()
    .filter((buffer) => {
      const relative = path.relative(root, fileURLToPath(buffer.uri));
      return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
    })
    .map((buffer) => [
      path.relative(root, fileURLToPath(buffer.uri)).split(path.sep).join("/"),
      buffer.getText(),
    ]));
}

async function contextForDocument(document: TextDocument): Promise<{
  root: string;
  entry: string;
  version: LanguageVersion;
  config: MyelinConfig;
} | undefined> {
  const file = fileURLToPath(document.uri);
  const boundary = projectRoot ? path.resolve(projectRoot) : path.parse(file).root;
  let directory = path.dirname(file);
  while (directory.startsWith(boundary)) {
    const configFile = await findConfig(directory);
    if (configFile) {
      const config = await loadConfig(configFile);
      return {
        root: directory,
        entry: config.entries[0]!,
        version: config.languageVersion ?? languageVersion,
        config,
      };
    }
    if (directory === boundary) break;
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return projectRoot && projectEntry && projectConfig
    ? { root: projectRoot, entry: projectEntry, version: languageVersion, config: projectConfig }
    : undefined;
}

documents.listen(connection);
connection.listen();
