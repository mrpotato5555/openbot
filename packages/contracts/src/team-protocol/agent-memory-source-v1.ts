import {
  type AdminDecoder,
  adminRoute,
  boolean,
  fields,
  identifier,
  nullable,
  type OptionalRouteCodec,
  oneOf,
  string,
} from "./admin-wire";

export const AGENT_MEMORY_SOURCE_CAPABILITY = "agent-memory-source-v1";
export const AGENT_MEMORY_SOURCE_SELF_HOSTED_CAPABILITY = "agent-memory-source-self-hosted-v1";

export const AGENT_MEMORY_SOURCE_ROUTES = {
  settings: "/v1/admin/agents/memory-source",
  update: "/v1/admin/agents/memory-source/update",
} as const;

export const AGENT_MEMORY_SOURCE_SELF_HOSTED_ROUTES = {
  settings: "/v1/admin/agents/memory-source/self-hosted",
  update: "/v1/admin/agents/memory-source/self-hosted/update",
} as const;

const choice = string(64);
const account = fields({ mcpServerId: identifier, name: string(200), signedIn: boolean });
const settings: AdminDecoder = fields({ memory: choice, account: nullable(account) });
const selfHosted = nullable(
  fields({ url: string(2_048), kind: oneOf("mcp", "rest"), hasKey: boolean }, { bank: string(128) }),
);
const selfHostedSettings: AdminDecoder = fields({ memory: choice, account: nullable(account), selfHosted });

export const AGENT_MEMORY_SOURCE_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [AGENT_MEMORY_SOURCE_ROUTES.settings, adminRoute(fields({ agentId: identifier }), settings)],
  [
    AGENT_MEMORY_SOURCE_ROUTES.update,
    adminRoute(fields({ agentId: identifier, memory: choice }, { mcpServerId: identifier }), settings),
  ],
  [AGENT_MEMORY_SOURCE_SELF_HOSTED_ROUTES.settings, adminRoute(fields({ agentId: identifier }), selfHostedSettings)],
  [
    AGENT_MEMORY_SOURCE_SELF_HOSTED_ROUTES.update,
    adminRoute(
      fields(
        { agentId: identifier, app: oneOf("hindsight", "mem0"), url: string(2_048) },
        { apiKey: string(8_192), bank: string(128), testOnly: boolean },
      ),
      selfHostedSettings,
    ),
  ],
]);
