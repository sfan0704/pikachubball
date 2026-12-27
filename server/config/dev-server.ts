import fs from "fs";
import { createServer as createHttpServer, type RequestListener, type Server } from "http";
import { createServer as createHttpsServer } from "https";

/**
 * Local development can serve HTTPS so Yahoo's Fantasy OAuth, which only
 * accepts https:// redirect URIs, can return to https://localhost. The
 * certificate comes from mkcert (see README). Production runs on Vercel and
 * never uses this.
 */
export function createDevServer(
  app: RequestListener,
  environment: NodeJS.ProcessEnv = process.env
): Server {
  const certFile = environment.DEV_HTTPS_CERT?.trim();
  const keyFile = environment.DEV_HTTPS_KEY?.trim();

  if (!certFile && !keyFile) {
    return createHttpServer(app);
  }
  if (!certFile || !keyFile) {
    throw new Error("DEV_HTTPS_CERT and DEV_HTTPS_KEY must be set together");
  }
  if (environment.NODE_ENV === "production") {
    throw new Error("DEV_HTTPS_CERT/DEV_HTTPS_KEY are for local development only");
  }

  return createHttpsServer(
    { cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) },
    app
  ) as unknown as Server;
}

/**
 * The Host names Vite's dev server answers to: this computer's names, plus the
 * opted-in listen address when it is a name rather than a wildcard. Anything
 * else is refused, so other sites can't reach the dev server through DNS.
 */
export function devAllowedHosts(listenHost: string): string[] {
  const hosts = ["localhost", "127.0.0.1"];
  const wildcard = listenHost === "0.0.0.0" || listenHost === "::";
  return wildcard || hosts.includes(listenHost) ? hosts : [...hosts, listenHost];
}
