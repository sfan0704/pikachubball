import type { Express, NextFunction, Request, RequestHandler, Response } from "express";
import { ForbiddenError } from "../../../shared/api/errors";
import { AUTH_NO_STORE_HEADERS } from "../auth/supabase-auth";
import { asyncHandler } from "../middleware/error-handler";
import type { AgentToolDependencies } from "../../mcp/agent-tool";
import { createMcpHandler } from "../../mcp/mcp-endpoint";

/** What the agent connector's routes need. */
export interface McpRouteDependencies {
  readonly appOrigin: string;
  readonly supabaseUrl: string;
  readonly requireAgentAuth: RequestHandler;
  readonly tools: AgentToolDependencies;
}

/** The protected-resource metadata (RFC 9728) agents read to find where to sign in. */
export function protectedResourceMetadata(appOrigin: string, supabaseUrl: string) {
  return {
    resource: `${appOrigin}/mcp`,
    authorization_servers: [`${supabaseUrl}/auth/v1`],
    bearer_methods_supported: ["header"],
    resource_name: "Pikachu Basketball",
  };
}

/**
 * Agents' servers send no Origin; a browser page on another site does. Refusing
 * any Origin but the app's own is the MCP guard against DNS rebinding.
 */
function refuseForeignOrigin(appOrigin: string): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const origin = req.get("origin");
    next(
      origin === undefined || origin === appOrigin
        ? undefined
        : new ForbiddenError("Cross-origin request refused")
    );
  };
}

/**
 * Registers the agent connector: `POST /mcp` for agents signed in through
 * Supabase's OAuth server, and the metadata that tells them how to sign in.
 */
export function registerMcpRoutes(
  app: Express,
  { appOrigin, supabaseUrl, requireAgentAuth, tools }: McpRouteDependencies
): void {
  const metadata = protectedResourceMetadata(appOrigin, supabaseUrl);
  // Public and holds no secret; agents that run in a browser (MCP Inspector) read it cross-site.
  app.get("/.well-known/oauth-protected-resource/mcp", (_req, res) => {
    res.set("Access-Control-Allow-Origin", "*").json(metadata);
  });

  app.use("/mcp", (_req, res, next) => {
    res.set(AUTH_NO_STORE_HEADERS);
    next();
  });
  app.post(
    "/mcp",
    refuseForeignOrigin(appOrigin),
    requireAgentAuth,
    asyncHandler(createMcpHandler(tools))
  );
  // Stateless: no server-sent stream to open and no session to end.
  app.all("/mcp", (_req, res) => {
    res
      .set("Allow", "POST")
      .status(405)
      .json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed" },
        id: null,
      });
  });
}
