import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../../vite.config.mts";
import { nanoid } from "nanoid";

const viteLogger = createLogger();

/** Serves the client through Vite's dev middleware, answering only to `allowedHosts`. */
export async function setupVite(app: Express, server: Server, allowedHosts: string[]) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);

  // The template is read at start and again whenever Vite sees it change, so no request
  // touches the file system and an edit still shows on the next page load.
  const clientTemplate = path.resolve(process.cwd(), "client", "index.html");
  let template = await fs.promises.readFile(clientTemplate, "utf-8");
  vite.watcher.add(clientTemplate);
  vite.watcher.on("change", (file) => {
    if (path.resolve(file) !== clientTemplate) return;
    fs.promises.readFile(clientTemplate, "utf-8").then(
      (contents) => {
        template = contents;
      },
      (error: unknown) => viteLogger.error(`Could not reload ${clientTemplate}: ${String(error)}`)
    );
  });

  app.use(async (req, res, next) => {
    try {
      const page = await vite.transformIndexHtml(
        req.originalUrl,
        template.replace(`src="/src/main.tsx"`, `src="/src/main.tsx?v=${nanoid()}"`)
      );
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(
  app: Express,
  distPath = path.resolve(process.cwd(), "dist", "public")
) {
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }

  app.use(express.static(distPath));

  // Static asset misses must remain misses. Returning the SPA document for a
  // JavaScript URL produces a misleading 200 with the wrong content type.
  app.use("/assets", (_req, res) => {
    res.status(404).type("text/plain").send("Asset not found");
  });
  app.get("/favicon.png", (_req, res) => {
    res.status(404).type("text/plain").send("Asset not found");
  });

  // Every other path is a client route: answer with the app shell, read once because a
  // build doesn't change while the server runs.
  const appShell = fs.readFileSync(path.resolve(distPath, "index.html"), "utf8");
  app.get("/{*path}", (_req, res) => {
    res.type("html").send(appShell);
  });
}
