import {
  AGENT_MEMORY_APP_NAMES,
  type AgentBackupModelSettings,
  type AgentBuiltinMemorySettings,
  type AgentEmailMailboxSettings,
  type AgentFastModel,
  type AgentFastModeSettings,
  type AgentHostSettings,
  type AgentMemoryApp,
  type AgentMemorySource,
  type AgentMemorySourceSettings,
  type AgentNewChatSettings,
  type AgentPlanCardSettings,
  type AgentSpeedSettings,
  type AgentSteeringModel,
  type AgentSummary,
  type AgentTaskLimitSettings,
  agentAutomationAllowed,
  agentComputerUseEnabled,
  agentFastModeSettings,
  agentMemoryAppAccountId,
  agentMemoryAppOwnsUrl,
  agentMemoryAppServerId,
  agentMemoryChoice,
  agentMemorySelfHostedConfig,
  agentMemorySelfHostedServerId,
  agentMemorySelfHostedUrl,
  agentNewChatAllowed,
  agentOpenBotMemoryActive,
  agentQuickAcknowledgementEnabled,
  agentSpeed,
  isAgentMemoryApp,
  isAgentMemoryAppServerId,
  type UpdateAgentBackupModelsInput,
  type UpdateAgentBuiltinMemoryInput,
  type UpdateAgentEmailMailboxInput,
  type UpdateAgentFastModeInput,
  type UpdateAgentHostSettingsInput,
  type UpdateAgentMemorySourceInput,
  type UpdateAgentNewChatInput,
  type UpdateAgentPlanCardInput,
  type UpdateAgentSpeedInput,
  type UpdateAgentTaskLimitInput,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Schema } from "effect";
import type { AgentService } from "../backend/agent-service";
import { causeHelpers } from "../backend/effect-boundary";
import { AgentNotFoundError } from "./agent-admin-settings";
import type { AgentDefaultsPreferenceStore } from "./agent-defaults-preference-store";
import type { BusyMessageModePreferenceStore } from "./busy-message-mode-preference-store";
import type { McpAccessControl } from "./mcp-access-store";
import type { VoiceAudioControl } from "./voice-audio-preference-store";

export class MemorySourceAccountError extends Error {}

export interface MemorySecretStore {
  get(agentId: string): string | null;
  set(agentId: string, apiKey: string | null): Effect.Effect<void, AgentHostSettingsFailure>;
}

export interface AgentHostSettingsDependencies {
  agents: Pick<
    AgentService,
    | "listAgents"
    | "listModels"
    | "updateAgent"
    | "listMcpServers"
    | "listMcpSignIns"
    | "removeMcpServer"
    | "saveMcpServer"
    | "testMcpServer"
  >;
  busyMessageMode: Pick<BusyMessageModePreferenceStore, "get">;
  agentDefaults: Pick<AgentDefaultsPreferenceStore, "get">;
  mcpAccess: Pick<McpAccessControl, "get" | "set" | "revision">;
  memorySecrets: MemorySecretStore;
  voiceAudio: Pick<VoiceAudioControl, "enabled">;
}

export interface AgentHostSettingsService {
  read(agentId: string): AgentHostSettings;
  update(input: UpdateAgentHostSettingsInput): Effect.Effect<AgentHostSettings, AgentHostSettingsFailure>;
  readBackupModels(agentId: string): AgentBackupModelSettings;
  updateBackupModels(
    input: UpdateAgentBackupModelsInput,
  ): Effect.Effect<AgentBackupModelSettings, AgentHostSettingsFailure>;
  readTaskLimit(agentId: string): AgentTaskLimitSettings;
  updateTaskLimit(input: UpdateAgentTaskLimitInput): Effect.Effect<AgentTaskLimitSettings, AgentHostSettingsFailure>;
  readNewChat(agentId: string): AgentNewChatSettings;
  updateNewChat(input: UpdateAgentNewChatInput): Effect.Effect<AgentNewChatSettings, AgentHostSettingsFailure>;
  readPlanCard(agentId: string): AgentPlanCardSettings;
  updatePlanCard(input: UpdateAgentPlanCardInput): Effect.Effect<AgentPlanCardSettings, AgentHostSettingsFailure>;
  readBuiltinMemory(agentId: string): AgentBuiltinMemorySettings;
  updateBuiltinMemory(
    input: UpdateAgentBuiltinMemoryInput,
  ): Effect.Effect<AgentBuiltinMemorySettings, AgentHostSettingsFailure>;
  readMemorySource(agentId: string): AgentMemorySourceSettings;
  updateMemorySource(
    input: UpdateAgentMemorySourceInput,
  ): Effect.Effect<AgentMemorySourceSettings, AgentHostSettingsFailure>;
  readEmailMailbox(agentId: string): AgentEmailMailboxSettings;
  updateEmailMailbox(
    input: UpdateAgentEmailMailboxInput,
  ): Effect.Effect<AgentEmailMailboxSettings, AgentHostSettingsFailure>;
  readFastMode(agentId: string): AgentFastModeSettings;
  updateFastMode(input: UpdateAgentFastModeInput): Effect.Effect<AgentFastModeSettings, AgentHostSettingsFailure>;
  listFastModels(): AgentFastModel[];
  readSpeed(agentId: string): AgentSpeedSettings;
  updateSpeed(input: UpdateAgentSpeedInput): Effect.Effect<AgentSpeedSettings, AgentHostSettingsFailure>;
  listSpeedModels(): AgentFastModel[];
  listSteeringModels(): AgentSteeringModel[];
  listAudioModels(): AgentSteeringModel[];
}

export function createAgentHostSettings({
  agents,
  busyMessageMode,
  agentDefaults,
  mcpAccess,
  memorySecrets,
  voiceAudio,
}: AgentHostSettingsDependencies): AgentHostSettingsService {
  function requireAgent(agentId: string): AgentSummary {
    const agent = agents.listAgents().find((candidate) => candidate.id === agentId);
    if (!agent) throw new AgentNotFoundError(sourceText("error.team.agentNotFound"));
    return agent;
  }
  function settings(agent: AgentSummary): AgentHostSettings {
    return {
      computerUse: agentComputerUseEnabled(agent),
      allowAutomation: agentAutomationAllowed(agent, agentDefaults.get()),
      busyMessageMode: agent.busyMessageMode ?? null,
      defaultBusyMessageMode: busyMessageMode.get().mode,
    };
  }
  const update = Effect.fn("AgentHostSettings.update")(function* ({
    agentId,
    ...changes
  }: UpdateAgentHostSettingsInput) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    const agent = yield* agents.updateAgent({ agentId, ...changes }).pipe(toAgentHostSettingsFailure);
    return settings(agent);
  });
  const backupModels = (agent: AgentSummary): AgentBackupModelSettings => ({
    backupModels: agent.backupModels ?? null,
    usageLimitReturn: agent.usageLimitReturn ?? null,
  });
  const updateBackupModels = Effect.fn("AgentHostSettings.updateBackupModels")(function* ({
    agentId,
    backupModels: next,
  }: UpdateAgentBackupModelsInput) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    const agent = yield* agents.updateAgent({ agentId, backupModels: next }).pipe(toAgentHostSettingsFailure);
    return backupModels(agent);
  });
  const taskLimit = (agent: AgentSummary): AgentTaskLimitSettings => ({ taskLimit: agent.taskLimit ?? null });
  const updateTaskLimit = Effect.fn("AgentHostSettings.updateTaskLimit")(function* ({
    agentId,
    taskLimit: next,
  }: UpdateAgentTaskLimitInput) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    const agent = yield* agents.updateAgent({ agentId, taskLimit: next }).pipe(toAgentHostSettingsFailure);
    return taskLimit(agent);
  });
  const newChat = (agent: AgentSummary): AgentNewChatSettings => ({
    allowNewChat: agentNewChatAllowed(agent, agentDefaults.get()),
  });
  const updateNewChat = Effect.fn("AgentHostSettings.updateNewChat")(function* ({
    agentId,
    allowNewChat,
  }: UpdateAgentNewChatInput) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    const agent = yield* agents.updateAgent({ agentId, allowNewChat }).pipe(toAgentHostSettingsFailure);
    return newChat(agent);
  });
  const planCard = (agent: AgentSummary): AgentPlanCardSettings => ({
    quickAcknowledgement: agentQuickAcknowledgementEnabled(agent, agentDefaults.get()),
  });
  const updatePlanCard = Effect.fn("AgentHostSettings.updatePlanCard")(function* ({
    agentId,
    quickAcknowledgement,
  }: UpdateAgentPlanCardInput) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    const agent = yield* agents.updateAgent({ agentId, quickAcknowledgement }).pipe(toAgentHostSettingsFailure);
    return planCard(agent);
  });
  const builtinMemory = (agent: AgentSummary): AgentBuiltinMemorySettings => ({
    memory: agentOpenBotMemoryActive(agent),
  });
  const updateBuiltinMemory = Effect.fn("AgentHostSettings.updateBuiltinMemory")(function* ({
    agentId,
    memory,
  }: UpdateAgentBuiltinMemoryInput) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    const before = requireAgent(agentId).memorySource;
    const agent = yield* agents.updateAgent({ agentId, memory, memorySource: null }).pipe(toAgentHostSettingsFailure);
    yield* removeMemoryConnection(agentId, before, null);
    return builtinMemory(agent);
  });
  const memorySource = (agent: AgentSummary): AgentMemorySourceSettings => {
    const memory = agentMemoryChoice(agent);
    const source = agent.memorySource;
    if (!source || !isAgentMemoryApp(memory)) return { memory, account: null, selfHosted: null };
    if (source.selfHosted) {
      const hasKey =
        source.selfHosted.kind === "rest"
          ? memorySecrets.get(agent.id) !== null
          : (agents.listMcpServers().find((candidate) => candidate.id === source.mcpServerId)?.headers.length ?? 0) > 0;
      return { memory, account: null, selfHosted: { ...source.selfHosted, hasKey } };
    }
    const config = agents.listMcpServers().find((candidate) => candidate.id === source.mcpServerId);
    const signedIn = agents
      .listMcpSignIns()
      .some((state) => state.mcpServerId === source.mcpServerId && state.signedIn);
    return {
      memory,
      account: {
        mcpServerId: source.mcpServerId,
        name: (config?.name ?? AGENT_MEMORY_APP_NAMES[source.app]).slice(0, 200),
        signedIn: config?.enabled === true && signedIn,
      },
      selfHosted: null,
    };
  };
  function requireMemoryApp(agentId: string, app: AgentMemoryApp, mcpServerId: string | undefined): string {
    const config = agents.listMcpServers().find((candidate) => candidate.id === mcpServerId);
    const signedIn = agents.listMcpSignIns().some((state) => state.mcpServerId === mcpServerId && state.signedIn);
    if (
      config?.transport !== "http" ||
      config.id !== agentMemoryAppServerId(app, agentId) ||
      !agentMemoryAppOwnsUrl(app, config.url) ||
      !signedIn
    )
      throw new MemorySourceAccountError(sourceText("error.agent.memorySourceAccount"));
    return config.id;
  }
  const probeMem0 = Effect.fn("AgentHostSettings.probeMem0")(function* (
    address: string,
    apiKey: string | undefined,
    scope: string,
  ) {
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(`${address}/memories?user_id=${encodeURIComponent(scope)}`, {
          headers: apiKey ? { "X-API-Key": apiKey } : {},
          signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        }),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    if (response.status === 401 || response.status === 403)
      return yield* new AgentHostSettingsFailure({
        cause: new Error(sourceText("error.agent.memorySourceKey")),
      });
    if (!response.ok)
      return yield* new AgentHostSettingsFailure({
        cause: new Error(sourceText("error.agent.memorySourceUnreachable")),
      });
    yield* Effect.tryPromise(() => response.body?.cancel() ?? Promise.resolve()).pipe(Effect.ignore);
  });
  const removeMemoryConnection = Effect.fn("AgentHostSettings.removeMemoryConnection")(function* (
    agentId: string,
    source: AgentMemorySource | undefined,
    next: AgentMemorySource | null,
  ) {
    if (!source) return;
    const keepsMcp = next !== null && next.selfHosted?.kind !== "rest" && next.mcpServerId === source.mcpServerId;
    const usedElsewhere = agents
      .listAgents()
      .some((agent) => agent.id !== agentId && agent.memorySource?.mcpServerId === source.mcpServerId);
    if (!keepsMcp && !usedElsewhere && isAgentMemoryAppServerId(source.mcpServerId))
      yield* agents.removeMcpServer({ mcpServerId: source.mcpServerId }).pipe(Effect.ignore);
    const keepsRestKey = next?.selfHosted?.kind === "rest";
    if (source.selfHosted?.kind === "rest" && !keepsRestKey && memorySecrets.get(agentId) !== null)
      yield* memorySecrets.set(agentId, null).pipe(Effect.ignore);
  });
  const keepAppFromAgents = Effect.fn("AgentHostSettings.keepMemoryAppFromAgents")(function* (mcpServerId: string) {
    const access = mcpAccess.get(mcpServerId);
    if (access.agents !== null && access.agents.length === 0) return;
    const existing = new Set(agents.listMcpServers().map((config) => config.id));
    yield* mcpAccess
      .set({ revision: mcpAccess.revision(), mcpServerId, access: { ...access, agents: [] } }, existing)
      .pipe(Effect.mapError((cause) => new AgentHostSettingsFailure({ cause })));
  });
  const keepAppForAgent = Effect.fn("AgentHostSettings.keepMemoryAppForAgent")(function* (
    mcpServerId: string,
    agentId: string,
  ) {
    const access = mcpAccess.get(mcpServerId);
    const existing = new Set(agents.listMcpServers().map((config) => config.id));
    yield* mcpAccess
      .set(
        {
          revision: mcpAccess.revision(),
          mcpServerId,
          access: { ...access, agents: [...new Set([...(access.agents ?? []), agentId])] },
        },
        existing,
      )
      .pipe(Effect.mapError((cause) => new AgentHostSettingsFailure({ cause })));
  });
  const updateMemorySource = Effect.fn("AgentHostSettings.updateMemorySource")(function* ({
    agentId,
    memory,
    mcpServerId,
    selfHosted,
    testOnly,
  }: UpdateAgentMemorySourceInput) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    const before = requireAgent(agentId).memorySource;
    if (!isAgentMemoryApp(memory)) {
      const agent = yield* agents
        .updateAgent({ agentId, memory: memory === "openbot", memorySource: null })
        .pipe(toAgentHostSettingsFailure);
      yield* removeMemoryConnection(agentId, before, null);
      return memorySource(agent);
    }
    if (selfHosted) {
      const address = agentMemorySelfHostedUrl(memory, selfHosted.url);
      const bank = memory === "hindsight" ? selfHosted.bank : undefined;
      if (memory === "hindsight") {
        const id = agentMemorySelfHostedServerId(memory, address, bank);
        const saved = agents.listMcpServers().find((candidate) => candidate.id === id);
        const config = agentMemorySelfHostedConfig(memory, address, bank);
        const previousKey = saved?.headers.find((header) => header.key.toLowerCase() === "authorization")?.value;
        const nextKey =
          selfHosted.apiKey === undefined
            ? previousKey
            : selfHosted.apiKey.trim()
              ? `Bearer ${selfHosted.apiKey.trim()}`
              : undefined;
        if (nextKey) config.headers = [{ key: "Authorization", value: nextKey }];
        const probe = yield* agents.testMcpServer({ config }).pipe(toAgentHostSettingsFailure);
        if (probe.error) return yield* new AgentHostSettingsFailure({ cause: new Error(probe.error) });
        if (testOnly) return memorySource(requireAgent(agentId));
        yield* agents.saveMcpServer({ config }).pipe(toAgentHostSettingsFailure);
        const access = mcpAccess.get(id);
        if (access.agents !== null && !access.agents.includes(agentId)) yield* keepAppForAgent(id, agentId);
        const agent = yield* agents
          .updateAgent({
            agentId,
            memory: true,
            memorySource: {
              app: memory,
              mcpServerId: id,
              selfHosted: { url: address, kind: "mcp", ...(bank === undefined ? {} : { bank }) },
            },
          })
          .pipe(toAgentHostSettingsFailure);
        yield* removeMemoryConnection(agentId, before, agent.memorySource ?? null);
        return memorySource(agent);
      }
      const key = selfHosted.apiKey === undefined ? memorySecrets.get(agentId) : selfHosted.apiKey.trim() || null;
      yield* probeMem0(address, key ?? undefined, agentMemoryAppAccountId(agentId));
      if (testOnly) return memorySource(requireAgent(agentId));
      if (selfHosted.apiKey !== undefined) yield* memorySecrets.set(agentId, key);
      const agent = yield* agents
        .updateAgent({
          agentId,
          memory: true,
          memorySource: {
            app: memory,
            mcpServerId: agentMemoryAppServerId(memory, agentId),
            selfHosted: { url: address, kind: "rest" },
          },
        })
        .pipe(toAgentHostSettingsFailure);
      yield* removeMemoryConnection(agentId, before, agent.memorySource ?? null);
      return memorySource(agent);
    }
    const id = yield* Effect.try({
      try: () => requireMemoryApp(agentId, memory, mcpServerId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    yield* keepAppFromAgents(id);
    const agent = yield* agents
      .updateAgent({ agentId, memory: true, memorySource: { app: memory, mcpServerId: id } })
      .pipe(toAgentHostSettingsFailure);
    yield* removeMemoryConnection(agentId, before, agent.memorySource ?? null);
    return memorySource(agent);
  });
  const readEmailMailbox = (agentId: string): AgentEmailMailboxSettings => ({
    emailAccountId: requireAgent(agentId).emailAccountId ?? null,
  });
  const updateEmailMailbox = Effect.fn("AgentHostSettings.updateEmailMailbox")(function* ({
    agentId,
    emailAccountId,
  }: UpdateAgentEmailMailboxInput) {
    const agent = yield* agents.updateAgent({ agentId, emailAccountId }).pipe(toAgentHostSettingsFailure);
    return { emailAccountId: agent.emailAccountId ?? null };
  });
  const fastMode = (agent: AgentSummary): AgentFastModeSettings => ({ fastMode: agent.fastMode ?? null });
  const writeFastMode = Effect.fn("AgentHostSettings.writeFastMode")(function* (
    agentId: string,
    next: boolean,
    ultrafast: boolean,
  ) {
    yield* Effect.try({
      try: () => requireAgent(agentId),
      catch: (cause) => new AgentHostSettingsFailure({ cause }),
    });
    return yield* agents
      .updateAgent({ agentId, fastMode: next, ...(next && ultrafast ? { ultrafast: true } : {}) })
      .pipe(toAgentHostSettingsFailure);
  });
  const updateFastMode = Effect.fn("AgentHostSettings.updateFastMode")(function* ({
    agentId,
    fastMode: next,
    ultrafast,
  }: UpdateAgentFastModeInput) {
    return fastMode(yield* writeFastMode(agentId, next, ultrafast === true));
  });
  const speed = (agent: AgentSummary): AgentSpeedSettings => ({
    speed: agentSpeed({ fastMode: agent.fastMode ?? null, ...(agent.ultrafast ? { ultrafast: true } : {}) }),
  });
  const updateSpeed = Effect.fn("AgentHostSettings.updateSpeed")(function* (input: UpdateAgentSpeedInput) {
    const { fastMode: next, ultrafast } = agentFastModeSettings({ speed: input.speed });
    return speed(yield* writeFastMode(input.agentId, next === true, ultrafast === true));
  });
  return {
    read: (agentId) => settings(requireAgent(agentId)),
    update: (input) => update(input).pipe(Effect.uninterruptible),
    readBackupModels: (agentId) => backupModels(requireAgent(agentId)),
    updateBackupModels: (input) => updateBackupModels(input).pipe(Effect.uninterruptible),
    readTaskLimit: (agentId) => taskLimit(requireAgent(agentId)),
    updateTaskLimit: (input) => updateTaskLimit(input).pipe(Effect.uninterruptible),
    readNewChat: (agentId) => newChat(requireAgent(agentId)),
    updateNewChat: (input) => updateNewChat(input).pipe(Effect.uninterruptible),
    readPlanCard: (agentId) => planCard(requireAgent(agentId)),
    updatePlanCard: (input) => updatePlanCard(input).pipe(Effect.uninterruptible),
    readBuiltinMemory: (agentId) => builtinMemory(requireAgent(agentId)),
    updateBuiltinMemory: (input) => updateBuiltinMemory(input).pipe(Effect.uninterruptible),
    readMemorySource: (agentId) => memorySource(requireAgent(agentId)),
    updateMemorySource: (input) => updateMemorySource(input).pipe(Effect.uninterruptible),
    readEmailMailbox,
    updateEmailMailbox: (input) => updateEmailMailbox(input).pipe(Effect.uninterruptible),
    readFastMode: (agentId) => fastMode(requireAgent(agentId)),
    updateFastMode: (input) => updateFastMode(input).pipe(Effect.uninterruptible),
    listFastModels: () =>
      agents
        .listModels()
        .flatMap(({ provider, id, fastServiceTier }) =>
          fastServiceTier && provider !== "claude" ? [{ provider, id, fastServiceTier }] : [],
        ),
    readSpeed: (agentId) => speed(requireAgent(agentId)),
    updateSpeed: (input) => updateSpeed(input).pipe(Effect.uninterruptible),
    listSpeedModels: () =>
      agents
        .listModels()
        .flatMap(({ provider, id, fastServiceTier, ultrafastServiceTier }) =>
          fastServiceTier
            ? [{ provider, id, fastServiceTier, ...(ultrafastServiceTier ? { ultrafastServiceTier } : {}) }]
            : [],
        ),
    listSteeringModels: () =>
      agents.listModels().flatMap(({ provider, id, steersTurns }) => (steersTurns ? [{ provider, id }] : [])),
    listAudioModels: () =>
      agents
        .listModels()
        .flatMap(({ provider, id, hearsAudio }) =>
          hearsAudio && voiceAudio.enabled(provider) ? [{ provider, id }] : [],
        ),
  };
}

export class AgentHostSettingsFailure extends Schema.TaggedError<AgentHostSettingsFailure>()(
  "AgentHostSettingsFailure",
  {
    cause: Schema.Defect(),
  },
) {}

const { rewrap: toAgentHostSettingsFailure } = causeHelpers(AgentHostSettingsFailure);
