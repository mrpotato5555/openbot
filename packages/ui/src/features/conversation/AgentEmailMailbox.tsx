import { Mail, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Text } from "@openbot/ui";
import { createEffect, createSignal } from "solid-js";
import { useText } from "../../text";

export interface AgentEmailMailboxAccount {
  id: string;
  address: string;
}

export interface AgentEmailMailboxApi {
  accounts(): Promise<readonly AgentEmailMailboxAccount[]>;
  update(agentId: string, emailAccountId: string | null): Promise<void>;
}

const DEFAULT_MAILBOX = "default";

export function AgentEmailMailboxRow(props: { agentId: string; current: string | null; api: AgentEmailMailboxApi }) {
  const { t, errorMessage } = useText();
  const [accounts, setAccounts] = createSignal<readonly AgentEmailMailboxAccount[]>([]);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  createEffect(
    () => props.api,
    (api) => {
      let live = true;
      void api.accounts().then(
        (list) => {
          if (live) setAccounts(list);
        },
        () => {
          if (live) setAccounts([]);
        },
      );
      return () => {
        live = false;
      };
    },
  );
  const options = () => {
    const ids = accounts().map((account) => account.id);
    return props.current && !ids.includes(props.current)
      ? [DEFAULT_MAILBOX, props.current, ...ids]
      : [DEFAULT_MAILBOX, ...ids];
  };
  const label = (choice: string) =>
    choice === DEFAULT_MAILBOX
      ? t("agentSettings.emailMailbox.default")
      : (accounts().find((account) => account.id === choice)?.address ?? choice);
  async function choose(next: string) {
    const emailAccountId = next === DEFAULT_MAILBOX ? null : next;
    if (emailAccountId === props.current || saving()) return;
    setSaving(true);
    setError(null);
    try {
      await props.api.update(props.agentId, emailAccountId);
    } catch (cause) {
      setError(errorMessage(cause, t("agentSettings.saveFailed")));
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <Select<string>
        options={options()}
        value={props.current ?? DEFAULT_MAILBOX}
        disabled={saving()}
        onChange={(next) => {
          if (next !== null) void choose(next);
        }}
        itemComponent={(item) => <SelectItem item={item.item}>{label(item.item.rawValue)}</SelectItem>}
      >
        <SelectTrigger class="agent-settings-runtime-row" aria-label={t("agentSettings.emailMailbox.title")}>
          <span class="settings-link-icon">
            <Mail aria-hidden="true" />
          </span>
          <span class="agent-settings-runtime-label">{t("agentSettings.emailMailbox.title")}</span>
          <SelectValue<string>>{(select) => label(select.selectedOption() ?? DEFAULT_MAILBOX)}</SelectValue>
        </SelectTrigger>
        <SelectContent />
      </Select>
      {error() ? (
        <div class="agent-session-setting-notes">
          <Text role="alert">{error()}</Text>
        </div>
      ) : null}
    </>
  );
}
