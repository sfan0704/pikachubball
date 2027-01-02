import type { Request, Response } from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { getRequestContext, type RequestContext } from "../http/request-context";
import { runTool, type AgentTool, type AgentToolDependencies } from "./agent-tool";
import { evaluateTradeTool } from "./tools/evaluate-trade";
import { getDailyReportTool } from "./tools/get-daily-report";
import { getDraftResultsTool } from "./tools/get-draft-results";
import { getLeagueRulesTool } from "./tools/get-league-rules";
import { getMatchupTool } from "./tools/get-matchup";
import { getNbaScheduleTool } from "./tools/get-nba-schedule";
import { getPendingMovesTool } from "./tools/get-pending-moves";
import { getPlayerGamesTool } from "./tools/get-player-games";
import { getRosterTool } from "./tools/get-roster";
import { getScheduleTool } from "./tools/get-schedule";
import { getStandingsTool } from "./tools/get-standings";
import { getTransactionsTool } from "./tools/get-transactions";
import { listLeaguesTool } from "./tools/list-leagues";
import { searchPlayersTool } from "./tools/search-players";
import { getProjectionsTool } from "./tools/get-projections";
import { checkProjectionsTool } from "./tools/check-projections";
import { getProjectionHistoryTool } from "./tools/get-projection-history";

/** How Pikachu introduces itself to agents. */
const SERVER_INFO = { name: "pikachu-basketball", version: "1.0.0" } as const;

/** Every tool an agent can call, in the order agents list them. */
export const AGENT_TOOLS: readonly AgentTool[] = [
  listLeaguesTool,
  getMatchupTool,
  getScheduleTool,
  getRosterTool,
  searchPlayersTool,
  getPlayerGamesTool,
  getStandingsTool,
  getNbaScheduleTool,
  getLeagueRulesTool,
  getDraftResultsTool,
  getTransactionsTool,
  getPendingMovesTool,
  getDailyReportTool,
  evaluateTradeTool,
];

/**
 * The Basketball Monster tools, only for the configured owner's agents. For
 * anyone else they aren't listed, so calling one is an unknown tool.
 */
export function projectionToolsFor(
  request: Pick<RequestContext, "user" | "agentClientId">,
  dependencies: AgentToolDependencies
): AgentTool[] {
  const projections = dependencies.projections;
  if (
    projections === null ||
    request.agentClientId === null ||
    request.user.userId !== projections.ownerUserId
  ) {
    return [];
  }
  const access = { ...projections, userId: request.user.userId };
  const tools = [getProjectionsTool(access), getProjectionHistoryTool];
  return projections.check === null ? tools : [...tools, checkProjectionsTool(projections.check)];
}

/**
 * The MCP server for one agent request: tools only, acting as the request's
 * user. All read, except the owner's `check_basketball_monster_projections`, which saves a copy of
 * their projections file and says so in its hints. A new one per request, because the endpoint is
 * stateless (any instance can answer any call).
 */
export function createMcpServer(
  request: RequestContext,
  dependencies: AgentToolDependencies
): McpServer {
  const server = new McpServer(SERVER_INFO, { capabilities: { tools: {} } });
  for (const tool of [...AGENT_TOOLS, ...projectionToolsFor(request, dependencies)]) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        // Strict, so a misspelled field is refused by name instead of
        // silently stripped before the tool runs (FAN-259).
        inputSchema: z.strictObject(tool.input),
        annotations: {
          readOnlyHint: tool.savesData !== true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      },
      (input: unknown) => runTool(tool, input, request, dependencies)
    );
  }
  return server;
}

/**
 * Builds the handler that answers one `POST /mcp` JSON-RPC request with one
 * JSON response: no MCP session id, no server-sent stream, nothing kept
 * between requests.
 */
export function createMcpHandler(dependencies: AgentToolDependencies) {
  return async function handleMcpRequest(req: Request, res: Response): Promise<void> {
    const server = createMcpServer(getRequestContext(req), dependencies);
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
  };
}
