import type { AgentEmailMailboxApi } from "@openbot/ui/features/conversation/AgentEmailMailbox";

export function desktopEmailMailboxApi(serverId: string | undefined): AgentEmailMailboxApi {
  return {
    accounts: async () =>
      (await window.openbot.email.overview(serverId)).accounts.map(({ id, address }) => ({ id, address })),
    update: async (agentId, emailAccountId) => {
      await window.openbot.agent.updateAgent({ agentId, emailAccountId }, serverId);
    },
  };
}
