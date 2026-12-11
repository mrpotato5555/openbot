import type {
  AgentEvent,
  AgentTask,
  AgentTasksSnapshot,
  ConversationMessage,
  ConversationSnapshot,
  TeamRealtimeEvent,
} from "@openbot/contracts/ipc";
import type { QueryClient } from "@tanstack/react-query";
import { type QueryScope, queryKeys } from "./query-keys";

type TaskDelta = Extract<AgentEvent, { type: "agent-task-conversation-delta" }>;

interface MergedTaskDelta {
  text: string;
  turnId: string;
  createdAt: string;
  itemType: TaskDelta["itemType"];
}

function applyTaskDeltas(conversation: ConversationSnapshot, deltas: readonly TaskDelta[]): ConversationSnapshot {
  let revision = conversation.revision;
  const merged = new Map<string, MergedTaskDelta>();
  for (const delta of deltas) {
    if (delta.revision <= revision) continue;
    revision = delta.revision;
    const previous = merged.get(delta.messageId);
    merged.set(delta.messageId, {
      text: (previous?.text ?? "") + delta.delta,
      turnId: previous?.turnId ?? delta.turnId,
      createdAt: previous?.createdAt ?? delta.createdAt,
      itemType: previous?.itemType ?? delta.itemType,
    });
  }
  if (merged.size === 0) return conversation;
  const messages = conversation.messages.map((message) => {
    const change = merged.get(message.id);
    if (!change) return message;
    merged.delete(message.id);
    return {
      ...message,
      text: message.text + change.text,
      status: "streaming" as const,
      ...(change.itemType !== undefined && message.itemType === undefined ? { itemType: change.itemType } : {}),
    };
  });
  for (const [id, change] of merged) {
    messages.push({
      id,
      turnId: change.turnId,
      author: "assistant" as const,
      text: change.text,
      createdAt: change.createdAt,
      status: "streaming" as const,
      ...(change.itemType === undefined ? {} : { itemType: change.itemType }),
    });
  }
  return { ...conversation, revision, messages };
}

interface PendingTaskDeltas {
  queryClient: QueryClient;
  queryKey: ReturnType<typeof queryKeys.agentTaskConversation>;
  deltas: TaskDelta[];
}

const pendingTaskDeltas = new Map<string, PendingTaskDeltas>();
let taskDeltaFlushWaits = false;

function flushTaskDeltas(): void {
  taskDeltaFlushWaits = false;
  const pending = [...pendingTaskDeltas.values()];
  pendingTaskDeltas.clear();
  for (const { queryClient, queryKey, deltas } of pending) {
    queryClient.setQueryData<ConversationSnapshot>(queryKey, (stored) => stored && applyTaskDeltas(stored, deltas));
  }
}

function queueTaskDelta(queryClient: QueryClient, scope: QueryScope, serverId: string, delta: TaskDelta): void {
  const queryKey = queryKeys.agentTaskConversation(scope, serverId, delta.taskId);
  const id = JSON.stringify(queryKey);
  const pending = pendingTaskDeltas.get(id);
  if (pending && pending.queryClient === queryClient) pending.deltas.push(delta);
  else {
    if (pending) flushTaskDeltas();
    pendingTaskDeltas.set(id, { queryClient, queryKey, deltas: [delta] });
  }
  if (taskDeltaFlushWaits) return;
  taskDeltaFlushWaits = true;
  requestAnimationFrame(flushTaskDeltas);
}

function withStoredBranches(snapshot: AgentTasksSnapshot, stored: AgentTasksSnapshot | undefined): AgentTasksSnapshot {
  if (!stored?.tasks.some((task) => task.branch)) return snapshot;
  const links = new Map(stored.tasks.flatMap((task) => (task.branch ? [[task.id, task.branch] as const] : [])));
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) => {
      const branch = task.branch === undefined ? links.get(task.id) : undefined;
      return branch ? { ...task, branch } : task;
    }),
  };
}

function reviewKey(snapshot: AgentTasksSnapshot | undefined): string {
  return (snapshot?.tasks ?? [])
    .filter((task) => task.state === "idle" && task.outcome !== null)
    .map((task) => `${task.id}:${task.outcome}`)
    .join("|");
}

function unreadKey(snapshot: AgentTasksSnapshot): string {
  return snapshot.tasks.map((task) => `${task.id}:${task.state}:${task.outcome}:${task.updatedAt}`).join("|");
}

const THREAD_UNREAD_REFRESH_MS = 1_500;
const threadUnreadRefreshes = new Map<string, ReturnType<typeof setTimeout>>();

export function refreshThreadUnread(queryClient: QueryClient, scope: QueryScope, serverId: string): void {
  const queryKey = queryKeys.agentThreadUnread(scope, serverId);
  const id = JSON.stringify(queryKey);
  if (threadUnreadRefreshes.has(id)) return;
  const refresh = () => {
    if (queryClient.isFetching({ queryKey, exact: true }) > 0) {
      threadUnreadRefreshes.set(id, setTimeout(refresh, THREAD_UNREAD_REFRESH_MS));
      return;
    }
    threadUnreadRefreshes.delete(id);
    void queryClient.invalidateQueries({ queryKey, exact: true });
  };
  threadUnreadRefreshes.set(id, setTimeout(refresh, THREAD_UNREAD_REFRESH_MS));
}

export function applyTaskEvent(
  queryClient: QueryClient,
  scope: QueryScope,
  serverId: string,
  event: AgentEvent | TeamRealtimeEvent,
): void {
  if (event.type === "agent-thread-reads-changed") {
    void queryClient.invalidateQueries({ queryKey: queryKeys.agentThreadReads(scope, serverId, event.agentId) });
    refreshThreadUnread(queryClient, scope, serverId);
    void queryClient.invalidateQueries({ queryKey: queryKeys.attentionQueue(scope, serverId), exact: true });
    return;
  }
  if (event.type === "browser-takeover-resolved") {
    void queryClient.invalidateQueries({ queryKey: queryKeys.attentionQueue(scope, serverId), exact: true });
    return;
  }
  if (event.type === "agent-tasks-changed") {
    const key = queryKeys.agentTasks(scope, serverId, event.snapshot.agentId);
    const stored = queryClient.getQueryData<AgentTasksSnapshot>(key);
    queryClient.setQueryData(key, withStoredBranches(event.snapshot, stored));
    if (!stored || reviewKey(stored) !== reviewKey(event.snapshot))
      void queryClient.invalidateQueries({ queryKey: queryKeys.attentionQueue(scope, serverId), exact: true });
    if (stored && event.snapshot.tasks.some((task) => !stored.tasks.some((entry) => entry.id === task.id)))
      void queryClient.invalidateQueries({ queryKey: key, exact: true });
    if (!stored || unreadKey(stored) !== unreadKey(event.snapshot)) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.agentThreadReads(scope, serverId, event.snapshot.agentId),
      });
      refreshThreadUnread(queryClient, scope, serverId);
    }
  } else if (event.type === "agent-task-conversation") {
    if (pendingTaskDeltas.size) flushTaskDeltas();
    queryClient.setQueryData<ConversationSnapshot>(
      queryKeys.agentTaskConversation(scope, serverId, event.taskId),
      (stored) => (stored && event.snapshot.revision < stored.revision ? stored : event.snapshot),
    );
  } else if (event.type === "agent-task-conversation-delta") {
    queueTaskDelta(queryClient, scope, serverId, event);
  }
}

export async function loadNewestTaskConversation(
  queryClient: QueryClient,
  queryKey: ReturnType<typeof queryKeys.agentTaskConversation>,
  load: () => Promise<ConversationSnapshot>,
): Promise<ConversationSnapshot> {
  const fetched = await load();
  const stored = queryClient.getQueryData<ConversationSnapshot>(queryKey);
  return stored && stored.revision > fetched.revision ? stored : fetched;
}

export function addStartedTask(queryClient: QueryClient, scope: QueryScope, serverId: string, task: AgentTask): void {
  queryClient.setQueryData<AgentTasksSnapshot>(queryKeys.agentTasks(scope, serverId, task.agentId), (stored) =>
    stored && !stored.tasks.some((entry) => entry.id === task.id)
      ? { ...stored, tasks: [task, ...stored.tasks] }
      : stored,
  );
}

export function taskThreadCheck(
  queryClient: QueryClient,
  scope: QueryScope,
  serverId: string,
): (agentId: string, threadId: string) => boolean {
  return (agentId, threadId) =>
    queryClient
      .getQueryData<AgentTasksSnapshot>(queryKeys.agentTasks(scope, serverId, agentId))
      ?.tasks.some((task) => task.threadId === threadId) ?? false;
}

export function taskTurnThread(
  queryClient: QueryClient,
  scope: QueryScope,
  serverId: string,
  agentId: string,
  turnId: string,
): string | null {
  return (
    queryClient
      .getQueryData<AgentTasksSnapshot>(queryKeys.agentTasks(scope, serverId, agentId))
      ?.tasks.find((task) => task.activeTurnId === turnId)?.threadId ?? null
  );
}

export function withoutTaskTurns(
  queryClient: QueryClient,
  scope: QueryScope,
  serverId: string,
  event: AgentEvent | TeamRealtimeEvent,
): AgentEvent | TeamRealtimeEvent | null {
  const tasksOf = (agentId: string) =>
    queryClient.getQueryData<AgentTasksSnapshot>(queryKeys.agentTasks(scope, serverId, agentId))?.tasks ?? [];
  const isTaskThread = taskThreadCheck(queryClient, scope, serverId);
  const taskThread = (request: { agentId: string; threadId: string }) =>
    isTaskThread(request.agentId, request.threadId);
  switch (event.type) {
    case "turn-started":
    case "turn-progress":
    case "prompt":
      return taskThread(event) ? null : event;
    case "approval":
      return taskThread(event.approval) ? null : event;
    case "browser-takeover-requested":
      return taskThread(event.request) ? null : event;
    case "runtime-snapshot": {
      const { snapshot } = event;
      const taskTurn = (work: { agentId: string; turnId: string | null }) =>
        work.turnId !== null && tasksOf(work.agentId).some((task) => task.activeTurnId === work.turnId);
      return {
        ...event,
        snapshot: {
          ...snapshot,
          activeTurns: snapshot.activeTurns.filter((turn) => !taskThread(turn)),
          work: snapshot.work.filter((work) => !taskTurn(work)),
          pendingPrompts: snapshot.pendingPrompts.filter((request) => !taskThread(request)),
          pendingApprovals: snapshot.pendingApprovals.filter((request) => !taskThread(request)),
          pendingBrowserTakeovers: snapshot.pendingBrowserTakeovers.filter((request) => !taskThread(request)),
        },
      };
    }
    default:
      return event;
  }
}

export function taskThreadMessages(
  queryClient: QueryClient,
  scope: QueryScope,
  serverId: string,
  agentId: string,
  threadId: string,
): readonly ConversationMessage[] | undefined {
  const task = queryClient
    .getQueryData<AgentTasksSnapshot>(queryKeys.agentTasks(scope, serverId, agentId))
    ?.tasks.find((entry) => entry.threadId === threadId);
  if (!task) return undefined;
  return (
    queryClient.getQueryData<ConversationSnapshot>(queryKeys.agentTaskConversation(scope, serverId, task.id))
      ?.messages ?? []
  );
}
