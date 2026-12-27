import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { UnauthorizedError } from "../../../shared/api/errors";
import type { Clock } from "../../utils/clock";

/** GitHub Actions' OpenID Connect issuer. */
export const GITHUB_ACTIONS_ISSUER = "https://token.actions.githubusercontent.com";

/** Which workflow may start a projections check: one file on `main` of one repository. */
export interface AllowedWorkflow {
  readonly repository: string;
  readonly workflowPath: string;
}

/** The projections schedule in this repository. */
export const PROJECTIONS_WORKFLOW: AllowedWorkflow = {
  repository: "sfan0704/pikachubball",
  workflowPath: ".github/workflows/projections.yml",
};

const claimsSchema = z.object({
  repository: z.string(),
  ref: z.string(),
  job_workflow_ref: z.string(),
  event_name: z.enum(["schedule", "workflow_dispatch"]),
});

/** Checks a GitHub Actions token; resolves when it is valid, throws UNAUTHORIZED otherwise. */
export type WorkflowTokenCheck = (token: string) => Promise<void>;

/** GitHub's published signing keys, fetched and cached by jose. */
export function githubActionsKeys(): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(`${GITHUB_ACTIONS_ISSUER}/.well-known/jwks`));
}

/**
 * Accepts only an OIDC token GitHub minted for the allowed workflow on `main`,
 * run by its schedule or by hand, with this app as the audience. No shared
 * secret: a fork's runs carry the fork's repository and are refused, and
 * nothing in GitHub can be copied to call the endpoint from elsewhere.
 */
export function createWorkflowTokenCheck(
  keys: JWTVerifyGetKey,
  audience: string,
  clock: Clock,
  workflow: AllowedWorkflow = PROJECTIONS_WORKFLOW
): WorkflowTokenCheck {
  const expectedWorkflowRef = `${workflow.repository}/${workflow.workflowPath}@refs/heads/main`;
  return async (token) => {
    let payload: unknown;
    try {
      ({ payload } = await jwtVerify(token, keys, {
        issuer: GITHUB_ACTIONS_ISSUER,
        audience,
        currentDate: new Date(clock.now()),
      }));
    } catch {
      throw new UnauthorizedError("Invalid workflow token");
    }
    const claims = claimsSchema.safeParse(payload);
    if (
      !claims.success ||
      claims.data.repository !== workflow.repository ||
      claims.data.ref !== "refs/heads/main" ||
      claims.data.job_workflow_ref !== expectedWorkflowRef
    ) {
      throw new UnauthorizedError("This workflow may not start a projections check");
    }
  };
}
