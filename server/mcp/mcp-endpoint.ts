import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

/** How Pikachu introduces itself to agents. */
const SERVER_INFO = { name: "pikachu-basketball", version: "1.0.0" } as const;

/**
 * The MCP server for one agent request: tools only, all read-only, acting as
 * the request's user. A new one per request, because the endpoint is
 * stateless (any instance can answer any call). It has no tools yet (FAN-174
 * adds them), so an agent that signs in sees an empty tool list.
 */
export function createMcpServer(): McpServer {
  return new McpServer(SERVER_INFO, { capabilities: { tools: {} } });
}

/**
 * Answers one `POST /mcp` JSON-RPC request with one JSON response: no MCP
 * session id, no server-sent stream, nothing kept between requests.
 */
export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
