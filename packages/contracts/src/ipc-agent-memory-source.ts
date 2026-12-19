import { INPUT_LIMITS } from "./input-limits";
import { isBoundedString, isIdentifier } from "./ipc-bounded-values";
import type { McpServerConfig } from "./ipc-mcp-servers";
import { mcpAccountFragment, mcpAccountUrl, withoutMcpAccountFragment } from "./mcp-accounts";
import { isBoolean, isDynamicRecord, isOneOf } from "./runtime-values";

export const AGENT_MEMORY_APPS = ["hindsight", "mem0"] as const;
export type AgentMemoryApp = (typeof AGENT_MEMORY_APPS)[number];

export const AGENT_MEMORY_CHOICES = ["openbot", "off", ...AGENT_MEMORY_APPS] as const;
export type AgentMemoryChoice = (typeof AGENT_MEMORY_CHOICES)[number];

export const AGENT_MEMORY_APP_URLS: Readonly<Record<AgentMemoryApp, string>> = {
  hindsight: "https://api.hindsight.ai/mcp",
  mem0: "https://mcp.mem0.ai/mcp/",
};

export const AGENT_MEMORY_APP_NAMES: Readonly<Record<AgentMemoryApp, string>> = {
  hindsight: "Hindsight",
  mem0: "Mem0",
};

export type AgentMemorySelfHostedKind = "mcp" | "rest";

export type AgentMemorySelfHosted = {
  url: string;
  kind: AgentMemorySelfHostedKind;
  bank?: string;
};

export type AgentMemorySelfHostedInput = {
  url: string;
  apiKey?: string;
  bank?: string;
};

export type AgentMemorySelfHostedSettings = AgentMemorySelfHosted & {
  hasKey: boolean;
};

export type AgentMemorySource = {
  app: AgentMemoryApp;
  mcpServerId: string;
  selfHosted?: AgentMemorySelfHosted;
};

export interface AgentMemorySourceAccount {
  mcpServerId: string;
  name: string;
  signedIn: boolean;
}

export interface AgentMemorySourceSettings {
  memory: AgentMemoryChoice;
  account: AgentMemorySourceAccount | null;
  selfHosted: AgentMemorySelfHostedSettings | null;
}

export interface UpdateAgentMemorySourceInput {
  agentId: string;
  memory: AgentMemoryChoice;
  mcpServerId?: string;
  selfHosted?: AgentMemorySelfHostedInput;
  testOnly?: boolean;
}

const ACCOUNT_NAME_LIMIT = 200;
const BANK_LIMIT = 128;

export function isAgentMemoryApp(value: unknown): value is AgentMemoryApp {
  return isOneOf(AGENT_MEMORY_APPS, value);
}

export function isAgentMemoryChoice(value: unknown): value is AgentMemoryChoice {
  return isOneOf(AGENT_MEMORY_CHOICES, value);
}

export function isAgentMemorySource(value: unknown): value is AgentMemorySource {
  return (
    isDynamicRecord(value) &&
    Object.keys(value).every((key) => key === "app" || key === "mcpServerId" || key === "selfHosted") &&
    isAgentMemoryApp(value.app) &&
    isIdentifier(value.mcpServerId) &&
    (value.selfHosted === undefined ||
      (isAgentMemorySelfHosted(value.selfHosted) && value.selfHosted.kind === (value.app === "mem0" ? "rest" : "mcp")))
  );
}

function isBank(value: unknown): value is string {
  return isBoundedString(value, BANK_LIMIT) && value.trim().length > 0;
}

function isHttpAddress(value: unknown): value is string {
  if (!isBoundedString(value, INPUT_LIMITS.mcpUrl) || value.length === 0) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function isAgentMemorySelfHosted(value: unknown): value is AgentMemorySelfHosted {
  return (
    isDynamicRecord(value) &&
    isHttpAddress(value.url) &&
    isOneOf(["mcp", "rest"] as const, value.kind) &&
    (value.bank === undefined || isBank(value.bank))
  );
}

function isAgentMemorySelfHostedSettings(value: unknown): value is AgentMemorySelfHostedSettings {
  return isDynamicRecord(value) && isBoolean(value.hasKey) && isAgentMemorySelfHosted(value);
}

function isAgentMemorySelfHostedInput(value: unknown): value is AgentMemorySelfHostedInput {
  return (
    isDynamicRecord(value) &&
    isHttpAddress(value.url) &&
    (value.apiKey === undefined || isBoundedString(value.apiKey, INPUT_LIMITS.mcpHeaderValue)) &&
    (value.bank === undefined || isBank(value.bank))
  );
}

export function agentMemoryChoice(agent: {
  memory?: boolean | undefined;
  memorySource?: AgentMemorySource | undefined;
}): AgentMemoryChoice {
  if (agent.memory === false) return "off";
  return agent.memorySource?.app ?? "openbot";
}

export function agentExternalMemory(agent: {
  memory?: boolean | undefined;
  memorySource?: AgentMemorySource | undefined;
}): AgentMemorySource | null {
  return agent.memory === false ? null : (agent.memorySource ?? null);
}

export function agentOpenBotMemoryActive(agent: {
  memory?: boolean | undefined;
  memorySource?: AgentMemorySource | undefined;
}): boolean {
  return agentMemoryChoice(agent) === "openbot";
}

export function agentMemoryAppServerId(app: AgentMemoryApp, agentId: string): string {
  return `memory-${app}-${agentId}`;
}

export function isAgentMemoryAppServerId(mcpServerId: string): boolean {
  return AGENT_MEMORY_APPS.some((app) => mcpServerId.startsWith(`memory-${app}-`));
}

export function agentMemoryAppAccountId(agentId: string): string {
  const safe = agentId.replace(/[^A-Za-z0-9-]/g, "-").slice(0, 48);
  return `memory-${safe || "agent"}`;
}

export function agentMemorySecretName(agentId: string): `openbot:${string}` {
  return `openbot:memory:${agentId}`;
}

function instanceHash(text: string): string {
  let first = 0x811c9dc5;
  let second = 0x01000193;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return `${first.toString(36)}${second.toString(36)}`;
}

export function agentMemorySelfHostedServerId(app: AgentMemoryApp, url: string, bank?: string): string {
  return `memory-${app}-${instanceHash(`${url}\u0000${bank ?? ""}`)}`;
}

export function agentMemorySelfHostedAccountId(app: AgentMemoryApp, url: string, bank?: string): string {
  return `${app}-${instanceHash(`${url}\u0000${bank ?? ""}`)}`;
}

export function agentMemorySelfHostedConfig(app: AgentMemoryApp, url: string, bank?: string): McpServerConfig {
  const account = agentMemorySelfHostedAccountId(app, url, bank);
  return {
    id: agentMemorySelfHostedServerId(app, url, bank),
    name: `${AGENT_MEMORY_APP_NAMES[app]} ${bank || new URL(url).host}`.slice(0, INPUT_LIMITS.mcpServerName),
    transport: "http",
    enabled: true,
    command: "",
    args: [],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
    url: mcpAccountUrl(url, account),
    headers: [],
  };
}

export function agentMemoryAppConfig(
  app: AgentMemoryApp,
  agentId: string,
  baseUrl: string = AGENT_MEMORY_APP_URLS[app],
): McpServerConfig {
  return {
    id: agentMemoryAppServerId(app, agentId),
    name: `${AGENT_MEMORY_APP_NAMES[app]} ${agentMemoryAppAccountId(agentId)}`,
    transport: "http",
    enabled: true,
    command: "",
    args: [],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
    url: mcpAccountUrl(baseUrl, agentMemoryAppAccountId(agentId)),
    headers: [],
  };
}

export function agentMemoryAppOwnsUrl(
  app: AgentMemoryApp,
  url: string,
  baseUrl: string = AGENT_MEMORY_APP_URLS[app],
): boolean {
  return mcpAccountFragment(url) !== null && withoutMcpAccountFragment(url) === baseUrl;
}

export function agentMemorySelfHostedUrl(app: AgentMemoryApp, address: string): string {
  const url = new URL(address.trim());
  const path = url.pathname.replace(/\/+$/u, "");
  if (app === "mem0") return `${url.origin}${path}`;
  const match = /^(.*?)\/mcp(?:\/|$)/u.exec(path);
  const base = match ? match[1] : path;
  return `${url.origin}${base}/mcp/`;
}

function isAccount(value: unknown): value is AgentMemorySourceAccount {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.mcpServerId) &&
    isBoundedString(value.name, ACCOUNT_NAME_LIMIT) &&
    isBoolean(value.signedIn)
  );
}

export function decodeAgentMemorySourceSettings(value: unknown): AgentMemorySourceSettings {
  if (
    !isDynamicRecord(value) ||
    !isAgentMemoryChoice(value.memory) ||
    (value.account !== null && !isAccount(value.account)) ||
    (value.selfHosted !== undefined && value.selfHosted !== null && !isAgentMemorySelfHostedSettings(value.selfHosted))
  )
    throw new Error("Invalid memory source.");
  const selfHosted = value.selfHosted ?? null;
  return {
    memory: value.memory,
    account:
      value.account === null
        ? null
        : { mcpServerId: value.account.mcpServerId, name: value.account.name, signedIn: value.account.signedIn },
    selfHosted:
      selfHosted === null
        ? null
        : {
            url: selfHosted.url,
            kind: selfHosted.kind,
            hasKey: selfHosted.hasKey,
            ...(selfHosted.bank === undefined ? {} : { bank: selfHosted.bank }),
          },
  };
}

export function parseUpdateAgentMemorySourceInput(value: unknown): UpdateAgentMemorySourceInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.agentId) ||
    !isAgentMemoryChoice(value.memory) ||
    (value.mcpServerId !== undefined && !isIdentifier(value.mcpServerId)) ||
    (value.selfHosted !== undefined && !isAgentMemorySelfHostedInput(value.selfHosted)) ||
    (value.testOnly !== undefined && !isBoolean(value.testOnly)) ||
    (value.testOnly === true && value.selfHosted === undefined) ||
    (value.mcpServerId !== undefined && value.selfHosted !== undefined) ||
    isAgentMemoryApp(value.memory) !== (value.mcpServerId !== undefined || value.selfHosted !== undefined)
  )
    throw new Error("Invalid memory source.");
  return {
    agentId: value.agentId,
    memory: value.memory,
    ...(value.mcpServerId === undefined ? {} : { mcpServerId: value.mcpServerId }),
    ...(value.selfHosted === undefined
      ? {}
      : {
          selfHosted: {
            url: value.selfHosted.url,
            ...(value.selfHosted.apiKey === undefined ? {} : { apiKey: value.selfHosted.apiKey }),
            ...(value.selfHosted.bank === undefined ? {} : { bank: value.selfHosted.bank.trim() }),
          },
        }),
    ...(value.testOnly === true ? { testOnly: true } : {}),
  };
}
