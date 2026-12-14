import path from "node:path";
import * as vscode from "vscode";
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from "vscode-languageclient/node";

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const serverModule = context.asAbsolutePath(path.join("dist", "server.cjs"));
  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.ipc },
    debug: {
      module: serverModule,
      transport: TransportKind.ipc,
      options: { execArgv: ["--nolazy", "--inspect=6009"] },
    },
  };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: "file", language: "myelin" }],
    initializationOptions: {
      languageVersion: vscode.workspace.getConfiguration("myelin").get("languageVersion", "0.1"),
    },
    synchronize: {
      fileEvents: vscode.workspace.createFileSystemWatcher("**/*.myl"),
    },
  };

  client = new LanguageClient(
    "myelinLanguageServer",
    "Myelin Language Server",
    serverOptions,
    clientOptions,
  );
  context.subscriptions.push(client);
  context.subscriptions.push(vscode.commands.registerCommand("myelin.showResolutionStatus", async (status: unknown) => {
    const document = await vscode.workspace.openTextDocument({
      language: "json",
      content: `${JSON.stringify(status, null, 2)}\n`,
    });
    await vscode.window.showTextDocument(document, { preview: true });
  }));
  await client.start();
}

export async function deactivate(): Promise<void> {
  await client?.stop();
}
