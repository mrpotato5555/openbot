import {
  AGENT_MEMORY_APP_NAMES,
  AGENT_MEMORY_CHOICES,
  type AgentMemoryApp,
  type AgentMemoryChoice,
  type AgentMemorySourceSettings,
  isAgentMemoryApp,
  type UpdateAgentMemorySourceInput,
} from "@openbot/contracts/ipc";
import {
  Brain,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SlidingTabs,
  Text,
  UserRound,
} from "@openbot/ui";
import { SettingsLinkRow } from "@openbot/ui/components/SettingsPanel";
import { createEffect, createSignal, createStore, Show } from "solid-js";
import { useText } from "../../text";
import {
  McpSignInPageNote,
  McpSignInRelayControls,
  type McpSignInRelaySource,
  relayDescriptionKey,
} from "../settings/McpSignInPage";

export interface AgentMemorySourceRelay {
  page: McpSignInRelaySource;
  open(): void | Promise<void>;
  paste(address: string): Promise<void>;
  cancel(): void;
}

export interface AgentMemorySourceApi {
  read(agentId: string): Promise<AgentMemorySourceSettings>;
  update(input: UpdateAgentMemorySourceInput): Promise<AgentMemorySourceSettings>;
  signIn(
    app: AgentMemoryApp,
    agentId: string,
    onRelay?: (relay: AgentMemorySourceRelay | null) => void,
  ): Promise<string>;
  cancelSignIn?(app: AgentMemoryApp, agentId: string): void;
  subscribe?(agentId: string, listener: () => void): () => void;
}

class SignInAbandoned extends Error {}

type MemorySourceMode = "platform" | "self-hosted";

interface MemorySourceState {
  data: AgentMemorySourceSettings | null;
  busy: boolean;
  error: string | null;
  signingIn: AgentMemoryApp | null;
  mode: MemorySourceMode;
  url: string;
  apiKey: string;
  bank: string;
  tested: boolean;
}

function emptyDialog(): Pick<MemorySourceState, "signingIn" | "mode" | "url" | "apiKey" | "bank" | "tested" | "error"> {
  return { signingIn: null, mode: "platform", url: "", apiKey: "", bank: "", tested: false, error: null };
}

export function AgentMemorySourceRows(props: {
  agentId: string;
  agentName: string;
  hostName?: string | undefined;
  api: AgentMemorySourceApi;
}) {
  const { t, errorMessage } = useText();
  const [state, setState] = createStore<MemorySourceState>({
    data: null,
    busy: false,
    ...emptyDialog(),
  });
  const [relay, setRelay] = createSignal<AgentMemorySourceRelay | null>(null);
  let generation = 0;
  let request = 0;
  let signInAttempt = 0;
  let waiting: AgentMemorySourceRelay | null = null;
  function showRelay(next: AgentMemorySourceRelay | null) {
    waiting = next;
    setRelay(next);
  }
  function stopRelay() {
    const current = waiting;
    if (!current) return;
    signInAttempt++;
    showRelay(null);
    current.cancel();
  }
  createEffect(
    () => [props.agentId, props.api] as const,
    ([agentId, api]) => {
      const current = ++generation;
      stopRelay();
      setState(() => ({ data: null, busy: false, ...emptyDialog() }));
      const read = async () => {
        const latest = ++request;
        try {
          const data = await api.read(agentId);
          if (generation === current && request === latest)
            setState((s) => {
              s.data = data;
            });
        } catch (error) {
          if (generation === current && request === latest)
            setState((s) => {
              s.error = errorMessage(error, t("agentSettings.memorySource.readFailed"));
            });
        }
      };
      void read();
      const stop = api.subscribe?.(agentId, () => void read());
      return () => {
        generation++;
        stopRelay();
        stop?.();
      };
    },
  );
  const choiceName = (choice: AgentMemoryChoice) =>
    isAgentMemoryApp(choice)
      ? AGENT_MEMORY_APP_NAMES[choice]
      : choice === "off"
        ? t("agentSettings.memorySource.off")
        : t("agentSettings.memorySource.openbot");
  async function save(
    run: (api: AgentMemorySourceApi, agentId: string) => Promise<AgentMemorySourceSettings>,
    abandoned?: () => boolean,
  ): Promise<boolean> {
    const current = generation;
    const latest = ++request;
    setState((s) => {
      s.busy = true;
      s.error = null;
    });
    try {
      const data = await run(props.api, props.agentId);
      if (generation === current && request === latest)
        setState((s) => {
          s.data = data;
        });
      return true;
    } catch (error) {
      if (generation === current && !abandoned?.())
        setState((s) => {
          s.error = errorMessage(error, t("agentSettings.saveFailed"));
        });
      return false;
    } finally {
      if (generation === current)
        setState((s) => {
          s.busy = false;
        });
    }
  }
  function choose(next: AgentMemoryChoice) {
    if (state.busy || next === state.data?.memory) return;
    if (isAgentMemoryApp(next)) {
      setState((s) => {
        s.signingIn = next;
        s.mode = "platform";
        s.url = "";
        s.apiKey = "";
        s.bank = "";
        s.tested = false;
        s.error = null;
      });
      return;
    }
    void save((api, agentId) => api.update({ agentId, memory: next }));
  }
  async function signIn() {
    const app = state.signingIn;
    if (!app) return;
    const attempt = ++signInAttempt;
    const current = () => attempt === signInAttempt;
    const onRelay = (next: AgentMemorySourceRelay | null) => {
      if (current()) showRelay(next);
    };
    const saved = await save(
      async (api, agentId) => {
        const mcpServerId = await api.signIn(app, agentId, onRelay);
        if (!current()) throw new SignInAbandoned();
        return api.update({ agentId, memory: app, mcpServerId });
      },
      () => !current(),
    );
    if (saved && current())
      setState((s) => {
        s.signingIn = null;
      });
  }
  function selfHostedInput(app: AgentMemoryApp) {
    const url = state.url.trim();
    const apiKey = state.apiKey.trim();
    const bank = app === "hindsight" ? state.bank.trim() : "";
    return { url, ...(apiKey ? { apiKey } : {}), ...(bank ? { bank } : {}) };
  }
  async function connectSelfHosted() {
    const app = state.signingIn;
    if (!app || state.busy) return;
    if (!state.url.trim()) {
      setState((s) => {
        s.error = t("agentSettings.memorySource.serverUrlRequired");
      });
      return;
    }
    const saved = await save(async (api, agentId) =>
      api.update({ agentId, memory: app, selfHosted: selfHostedInput(app) }),
    );
    if (saved)
      setState((s) => {
        s.signingIn = null;
        s.apiKey = "";
      });
  }
  async function testConnection() {
    const app = state.signingIn;
    if (!app || state.busy) return;
    if (!state.url.trim()) {
      setState((s) => {
        s.error = t("agentSettings.memorySource.serverUrlRequired");
      });
      return;
    }
    setState((s) => {
      s.busy = true;
      s.error = null;
      s.tested = false;
    });
    try {
      await props.api.update({
        agentId: props.agentId,
        memory: app,
        selfHosted: selfHostedInput(app),
        testOnly: true,
      });
      setState((s) => {
        s.tested = true;
      });
    } catch (error) {
      setState((s) => {
        s.error = errorMessage(error, t("agentSettings.saveFailed"));
      });
    } finally {
      setState((s) => {
        s.busy = false;
      });
    }
  }
  function cancelSignIn() {
    const app = state.signingIn;
    const relayed = waiting !== null;
    stopRelay();
    signInAttempt++;
    if (app && state.busy && !relayed && state.mode === "platform") props.api.cancelSignIn?.(app, props.agentId);
    setState((s) => {
      s.signingIn = null;
      s.mode = "platform";
      s.url = "";
      s.apiKey = "";
      s.error = null;
    });
  }
  const signInName = () => AGENT_MEMORY_APP_NAMES[state.signingIn ?? "hindsight"];
  const signInDescription = () => {
    if (state.mode === "self-hosted")
      return t("agentSettings.memorySource.selfHostedDescription", { name: signInName() });
    const waitingPage = relay()?.page;
    return waitingPage
      ? t(relayDescriptionKey(waitingPage), { page: waitingPage.authorizeHost, host: props.hostName ?? "" })
      : t("agentSettings.memorySource.signInDescription", { name: signInName(), agent: props.agentName });
  };
  const selfHostedAddress = () => {
    try {
      return new URL(state.data?.selfHosted?.url ?? "").host;
    } catch {
      return state.data?.selfHosted?.url ?? "";
    }
  };
  const account = () => state.data?.account ?? null;
  const selfHosted = () => state.data?.selfHosted ?? null;
  const app = () => {
    const memory = state.data?.memory;
    return memory && isAgentMemoryApp(memory) ? memory : null;
  };
  return (
    <>
      <Select<AgentMemoryChoice>
        options={[...AGENT_MEMORY_CHOICES]}
        value={state.data?.memory ?? null}
        disabled={state.busy || !state.data}
        onChange={(next) => {
          if (next !== null) choose(next);
        }}
        itemComponent={(item) => <SelectItem item={item.item}>{choiceName(item.item.rawValue)}</SelectItem>}
      >
        <SelectTrigger class="agent-settings-runtime-row" aria-label={t("agentSettings.memorySource.title")}>
          <span class="settings-link-icon">
            <Brain aria-hidden="true" />
          </span>
          <span class="agent-settings-runtime-label">{t("agentSettings.memorySource.title")}</span>
          <SelectValue<AgentMemoryChoice>>
            {(select) => {
              const value = select.selectedOption() ?? state.data?.memory;
              return value ? choiceName(value) : "";
            }}
          </SelectValue>
        </SelectTrigger>
        <SelectContent />
      </Select>
      <Show when={app()}>
        {(current) => (
          <SettingsLinkRow
            icon={<UserRound aria-hidden="true" />}
            label={
              selfHosted()
                ? t("agentSettings.memorySource.connection", { name: AGENT_MEMORY_APP_NAMES[current()] })
                : t("agentSettings.memorySource.account", { name: AGENT_MEMORY_APP_NAMES[current()] })
            }
            value={
              selfHosted()
                ? t("agentSettings.memorySource.selfHostedValue", { host: selfHostedAddress() })
                : account()?.signedIn
                  ? t("agentSettings.memorySource.signedIn")
                  : t("agentSettings.memorySource.signIn")
            }
            onClick={() =>
              setState((s) => {
                s.signingIn = current();
                s.mode = selfHosted() ? "self-hosted" : "platform";
                s.url = selfHosted()?.url ?? "";
                s.bank = selfHosted()?.bank ?? "";
                s.apiKey = "";
                s.tested = false;
                s.error = null;
              })
            }
          />
        )}
      </Show>
      <Show when={state.signingIn === null && state.error}>
        {(message) => (
          <div class="agent-session-setting-notes">
            <Text role="alert">{message()}</Text>
            <Show when={!state.data}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const agentId = props.agentId;
                  void save((api) => api.read(agentId));
                }}
              >
                {t("common.retry")}
              </Button>
            </Show>
          </div>
        )}
      </Show>
      <ConfirmDialog
        open={state.signingIn !== null}
        tone="default"
        title={
          state.mode === "self-hosted"
            ? t("agentSettings.memorySource.selfHostedTitle", { name: signInName() })
            : t("agentSettings.memorySource.signInTitle", { name: signInName(), agent: props.agentName })
        }
        description={signInDescription()}
        confirmLabel={
          state.mode === "self-hosted"
            ? t("agentSettings.memorySource.connect")
            : t("agentSettings.memorySource.signIn")
        }
        pendingLabel={
          state.mode === "self-hosted"
            ? t("agentSettings.memorySource.connecting")
            : t("agentSettings.memorySource.signingIn")
        }
        dismissWhilePending
        secondaryLabel={state.mode === "self-hosted" ? t("agentSettings.memorySource.test") : undefined}
        onSecondary={state.mode === "self-hosted" ? () => void testConnection() : undefined}
        error={state.signingIn !== null ? (state.error ?? undefined) : undefined}
        onCancel={cancelSignIn}
        onConfirm={() => (state.mode === "self-hosted" ? connectSelfHosted() : signIn())}
      >
        <div class="agent-memory-source-connect">
          <SlidingTabs.Root
            value={state.mode}
            onChange={(value) => {
              if (value !== "platform" && value !== "self-hosted") return;
              setState((s) => {
                s.mode = value;
                s.error = null;
              });
            }}
          >
            <SlidingTabs.List aria-label={t("agentSettings.memorySource.title")}>
              <SlidingTabs.Trigger value="platform">{t("agentSettings.memorySource.platform")}</SlidingTabs.Trigger>
              <SlidingTabs.Trigger value="self-hosted">
                {t("agentSettings.memorySource.selfHosted")}
              </SlidingTabs.Trigger>
            </SlidingTabs.List>
            <SlidingTabs.ContentSlot>
              <SlidingTabs.Content value="platform">
                <Show when={relay()} keyed>
                  {(waitingRelay) => (
                    <>
                      <McpSignInRelayControls
                        page={waitingRelay.page}
                        onOpen={waitingRelay.open}
                        onPaste={waitingRelay.paste}
                      />
                      <Show when={props.hostName}>{(hostName) => <McpSignInPageNote hostName={hostName()} />}</Show>
                    </>
                  )}
                </Show>
              </SlidingTabs.Content>
              <SlidingTabs.Content value="self-hosted">
                <Field
                  label={t("agentSettings.memorySource.serverUrl")}
                  description={
                    state.signingIn === "mem0"
                      ? t("agentSettings.memorySource.mem0UrlHint")
                      : t("agentSettings.memorySource.hindsightUrlHint")
                  }
                >
                  <Input
                    value={state.url}
                    placeholder={t("agentSettings.memorySource.serverUrlPlaceholder")}
                    disabled={state.busy}
                    autocomplete="off"
                    spellcheck={false}
                    onValueChange={(value) =>
                      setState((s) => {
                        s.url = value;
                        s.tested = false;
                      })
                    }
                  />
                </Field>
                <Show when={state.signingIn === "hindsight"}>
                  <Field
                    label={t("agentSettings.memorySource.memoryBank")}
                    description={t("agentSettings.memorySource.memoryBankHint")}
                  >
                    <Input
                      value={state.bank}
                      disabled={state.busy}
                      autocomplete="off"
                      spellcheck={false}
                      onValueChange={(value) =>
                        setState((s) => {
                          s.bank = value;
                          s.tested = false;
                        })
                      }
                    />
                  </Field>
                </Show>
                <Field
                  label={t("agentSettings.memorySource.apiKey")}
                  description={
                    selfHosted()?.hasKey
                      ? t("agentSettings.memorySource.apiKeySavedHint")
                      : t("agentSettings.memorySource.apiKeyHint")
                  }
                >
                  <Input
                    type="password"
                    value={state.apiKey}
                    disabled={state.busy}
                    autocomplete="off"
                    spellcheck={false}
                    onValueChange={(value) =>
                      setState((s) => {
                        s.apiKey = value;
                        s.tested = false;
                      })
                    }
                  />
                </Field>
                <Show when={state.tested}>
                  <Text role="status">{t("agentSettings.memorySource.testOk")}</Text>
                </Show>
              </SlidingTabs.Content>
            </SlidingTabs.ContentSlot>
          </SlidingTabs.Root>
        </div>
      </ConfirmDialog>
    </>
  );
}
