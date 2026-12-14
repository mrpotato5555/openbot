import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { withoutElectronRuntimeFlags } from "./electron-spawn-env";

const logger = createOpenBotLogger("sidebar-shell-e2e");

const projectRoot = resolve(import.meta.dirname, "..");
const reportPath = resolve(projectRoot, ".openbot-build", "sidebar-shell", "report.json");
const storybookPort = Number(process.env.OPENBOT_SHELL_E2E_STORYBOOK_PORT ?? 6006);
const electronBinary = resolve(projectRoot, "node_modules", "electron", "dist", "electron");
const probeScript = resolve(projectRoot, "scripts", "sidebar-shell-probe.cjs");

type StyleFacts = {
  exists: boolean;
  order: number;
  borderRadius: string;
  borderTopWidth: string;
  backgroundColor: string;
  backdropFilter: string;
  flexDirection: string;
};

const storyUrl = `http://127.0.0.1:${storybookPort}/iframe.html?id=app--playground&viewMode=story`;

async function waitForStorybook(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let seen = false;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/index.json`);
      if (response.ok) {
        seen = true;
        const story = await fetch(`http://127.0.0.1:${port}/iframe.html?id=app--playground&viewMode=story`);
        if (story.ok) {
          await new Promise((resolve) => setTimeout(resolve, 20_000));
          return;
        }
      }
    } catch {
      if (seen) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        continue;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`storybook did not serve the story on port ${port}`);
}

function readStyleFacts(value: unknown): StyleFacts | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("exists" in value) || !("order" in value)) return null;
  if (typeof value.exists !== "boolean" || typeof value.order !== "number") return null;
  if (!value.exists) {
    return {
      exists: false,
      order: value.order,
      borderRadius: "",
      borderTopWidth: "",
      backgroundColor: "",
      backdropFilter: "",
      flexDirection: "",
    };
  }
  if (!("borderRadius" in value) || !("borderTopWidth" in value) || !("backgroundColor" in value)) return null;
  if (!("backdropFilter" in value) || !("flexDirection" in value)) return null;
  if (
    typeof value.borderRadius !== "string" ||
    typeof value.borderTopWidth !== "string" ||
    typeof value.backgroundColor !== "string" ||
    typeof value.backdropFilter !== "string" ||
    typeof value.flexDirection !== "string"
  ) {
    return null;
  }
  return {
    exists: value.exists,
    order: value.order,
    borderRadius: value.borderRadius,
    borderTopWidth: value.borderTopWidth,
    backgroundColor: value.backgroundColor,
    backdropFilter: value.backdropFilter,
    flexDirection: value.flexDirection,
  };
}

function parseProbeFacts(value: unknown): {
  leftColumn: StyleFacts;
  footer: StyleFacts;
  usageGroup: StyleFacts;
  featuresGroup: StyleFacts;
  addButton: StyleFacts;
  headerActions: StyleFacts;
  headerActionPills: { total: number; pill: number } | null;
  noBlur: boolean;
  canvas: string;
  overflowChip: boolean;
  ringGeometry: { count: number; sizes: number[]; clipped: number } | null;
  agentSnippet: { previewVisible: boolean; nameVisible: boolean } | null;
  leftColumnInset: { left: number; top: number; right: number; bottom: number } | null;
  darwin: boolean;
  settingsHidden: boolean;
  railLogo: boolean;
  footerButtons: {
    count: number;
    uniform: boolean;
    heights: string[];
    odd: string[];
    minGap: number | null;
    rows: number;
  } | null;
} {
  assert.ok(typeof value === "object" && value !== null, "the probe did not return an object");
  if (!("leftColumn" in value) || !("footer" in value) || !("usageGroup" in value) || !("featuresGroup" in value)) {
    throw new Error("the probe facts are missing the rail facts");
  }
  if (!("addButton" in value) || !("headerActions" in value) || !("headerActionPills" in value)) {
    throw new Error("the probe facts are missing the header facts");
  }
  if (
    !("canvas" in value) ||
    !("overflowChip" in value) ||
    !("noBlur" in value) ||
    !("ringGeometry" in value) ||
    !("agentSnippet" in value)
  ) {
    throw new Error("the probe facts are missing the environment facts");
  }
  if (!("leftColumnInset" in value) || !("darwin" in value) || !("settingsHidden" in value)) {
    throw new Error("the probe facts are missing the geometry facts");
  }
  if (!("railLogo" in value) || !("footerButtons" in value)) {
    throw new Error("the probe facts are missing the footer facts");
  }
  const leftColumn = readStyleFacts(value.leftColumn);
  const footer = readStyleFacts(value.footer);
  const usageGroup = readStyleFacts(value.usageGroup);
  const featuresGroup = readStyleFacts(value.featuresGroup);
  const addButton = readStyleFacts(value.addButton);
  const headerActions = readStyleFacts(value.headerActions);
  assert.ok(
    leftColumn && footer && usageGroup && featuresGroup && addButton && headerActions,
    "the probe facts are malformed",
  );
  return {
    leftColumn,
    footer,
    usageGroup,
    featuresGroup,
    addButton,
    headerActions,
    headerActionPills:
      typeof value.headerActionPills === "object" &&
      value.headerActionPills !== null &&
      "total" in value.headerActionPills &&
      "pill" in value.headerActionPills &&
      typeof value.headerActionPills.total === "number" &&
      typeof value.headerActionPills.pill === "number"
        ? { total: value.headerActionPills.total, pill: value.headerActionPills.pill }
        : null,
    noBlur: "noBlur" in value && value.noBlur === true,
    canvas: typeof value.canvas === "string" ? value.canvas : "",
    overflowChip: value.overflowChip === true,
    ringGeometry:
      typeof value.ringGeometry === "object" &&
      value.ringGeometry !== null &&
      "count" in value.ringGeometry &&
      "sizes" in value.ringGeometry &&
      "clipped" in value.ringGeometry &&
      typeof value.ringGeometry.count === "number" &&
      Array.isArray(value.ringGeometry.sizes) &&
      typeof value.ringGeometry.clipped === "number"
        ? { count: value.ringGeometry.count, sizes: value.ringGeometry.sizes, clipped: value.ringGeometry.clipped }
        : null,
    agentSnippet:
      typeof value.agentSnippet === "object" &&
      value.agentSnippet !== null &&
      "previewVisible" in value.agentSnippet &&
      "nameVisible" in value.agentSnippet &&
      typeof value.agentSnippet.previewVisible === "boolean" &&
      typeof value.agentSnippet.nameVisible === "boolean"
        ? { previewVisible: value.agentSnippet.previewVisible, nameVisible: value.agentSnippet.nameVisible }
        : null,
    darwin: value.darwin === true,
    leftColumnInset:
      typeof value.leftColumnInset === "object" &&
      value.leftColumnInset !== null &&
      "left" in value.leftColumnInset &&
      "top" in value.leftColumnInset &&
      "right" in value.leftColumnInset &&
      "bottom" in value.leftColumnInset &&
      typeof value.leftColumnInset.left === "number" &&
      typeof value.leftColumnInset.top === "number" &&
      typeof value.leftColumnInset.right === "number" &&
      typeof value.leftColumnInset.bottom === "number"
        ? {
            left: value.leftColumnInset.left,
            top: value.leftColumnInset.top,
            right: value.leftColumnInset.right,
            bottom: value.leftColumnInset.bottom,
          }
        : null,
    settingsHidden: value.settingsHidden === true,
    railLogo: value.railLogo === true,
    footerButtons:
      typeof value.footerButtons === "object" &&
      value.footerButtons !== null &&
      "count" in value.footerButtons &&
      "uniform" in value.footerButtons &&
      "heights" in value.footerButtons &&
      "odd" in value.footerButtons &&
      "minGap" in value.footerButtons &&
      typeof value.footerButtons.count === "number" &&
      typeof value.footerButtons.uniform === "boolean" &&
      Array.isArray(value.footerButtons.heights) &&
      Array.isArray(value.footerButtons.odd) &&
      "rows" in value.footerButtons &&
      typeof value.footerButtons.rows === "number"
        ? {
            count: value.footerButtons.count,
            uniform: value.footerButtons.uniform,
            heights: value.footerButtons.heights,
            odd: value.footerButtons.odd,
            rows: value.footerButtons.rows,
            minGap:
              "minGap" in value.footerButtons && typeof value.footerButtons.minGap === "number"
                ? value.footerButtons.minGap
                : null,
          }
        : null,
  };
}

async function storybookAlreadyRunning(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/index.json`);
    return response.ok;
  } catch {
    return false;
  }
}

async function main() {
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  const record = (name: string, ok: boolean, detail: string) => {
    checks.push({ name, ok, detail });
    if (!ok) logger.error(`${name}: ${detail}`);
  };

  const running = await storybookAlreadyRunning(storybookPort);
  const storybook = running
    ? null
    : spawn("bun", ["run", "--cwd", projectRoot, "storybook", "--", "--no-open"], {
        cwd: projectRoot,
        env: { ...withoutElectronRuntimeFlags(process.env) },
        stdio: "ignore",
        shell: false,
      });

  try {
    await waitForStorybook(storybookPort, 180_000);

    const probe = spawn(
      electronBinary,
      [probeScript, storyUrl, "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
      {
        cwd: projectRoot,
        env: { ...withoutElectronRuntimeFlags(process.env), DISPLAY: process.env.DISPLAY ?? ":0" },
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
      },
    );
    const output = await new Promise<string>((resolveOutput, rejectOutput) => {
      let buffer = "";
      probe.stdout?.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
      });
      probe.stderr?.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
      });
      probe.once("error", rejectOutput);
      probe.once("exit", () => resolveOutput(buffer));
    });

    const marker = output.lastIndexOf("SIDEBAR_SHELL_FACTS:");
    assert.ok(marker >= 0, `the probe produced no facts: ${output.slice(-400)}`);
    const facts = parseProbeFacts(JSON.parse(output.slice(marker + "SIDEBAR_SHELL_FACTS:".length)));

    record(
      "single-sidebar-card",
      facts.leftColumn.exists && facts.leftColumn.borderRadius === "18px" && facts.footer.borderRadius === "0px",
      `.app-left-column radius=${facts.leftColumn.borderRadius} footer radius=${facts.footer.borderRadius}`,
    );
    record("shell-is-pure-black", facts.canvas === "rgb(0, 0, 0)", `body background=${facts.canvas}`);
    record("no-usage-overflow-chip", facts.overflowChip === false, `overflow chip present=${facts.overflowChip}`);
    record(
      "usage-group-above-features",
      facts.usageGroup.exists && facts.featuresGroup.exists && facts.usageGroup.order < facts.featuresGroup.order,
      `usage order=${facts.usageGroup.order} features order=${facts.featuresGroup.order}`,
    );
    record(
      "footer-is-flat",
      facts.footer.exists &&
        facts.footer.borderTopWidth === "1px" &&
        facts.footer.backgroundColor === "rgba(0, 0, 0, 0)",
      `.app-left-footer border=${facts.footer.borderTopWidth} background=${facts.footer.backgroundColor}`,
    );
    record(
      "footer-has-glass-blur",
      (facts.leftColumn.exists && facts.leftColumn.backdropFilter !== "none") || facts.noBlur,
      `.app-left-column backdrop-filter=${facts.leftColumn.backdropFilter} no-blur=${facts.noBlur}`,
    );
    record(
      "add-button-is-glass",
      facts.addButton.exists && facts.addButton.backgroundColor !== "rgb(240, 240, 240)",
      `.sidebar-new-button background=${facts.addButton.backgroundColor}`,
    );
    record(
      "add-button-is-round",
      facts.addButton.exists && facts.addButton.borderRadius === "999px",
      `.sidebar-new-button border-radius=${facts.addButton.borderRadius}`,
    );
    record(
      "header-actions-have-bubbles",
      facts.headerActions.exists && facts.headerActionPills !== null && facts.headerActionPills.pill > 0,
      `.conversation-header-actions pills=${JSON.stringify(facts.headerActionPills)}`,
    );
    const inset = facts.leftColumnInset;
    record(
      "sidebar-inset-from-window",
      inset !== null &&
        (facts.darwin
          ? inset.right >= 8 && inset.bottom >= 8
          : inset.left >= 8 && inset.top >= 8 && inset.right >= 8 && inset.bottom >= 8),
      `.app-left-column inset=${JSON.stringify(inset)} darwin=${facts.darwin}`,
    );
    record(
      "sidebar-hidden-in-settings",
      facts.settingsHidden,
      `.app-left-column hidden in settings=${facts.settingsHidden}`,
    );
    record("rail-logo-removed", facts.railLogo === false, `rail logo present=${facts.railLogo}`);
    record(
      "footer-buttons-uniform",
      facts.footerButtons !== null &&
        facts.footerButtons.count > 0 &&
        facts.footerButtons.uniform &&
        facts.footerButtons.rows <= 3 &&
        (facts.footerButtons.minGap === null || facts.footerButtons.minGap >= 7),
      `footer buttons=${JSON.stringify(facts.footerButtons)}`,
    );
    record(
      "usage-rings-fit-buttons",
      facts.ringGeometry !== null && facts.ringGeometry.count > 0 && facts.ringGeometry.clipped === 0,
      `rings=${JSON.stringify(facts.ringGeometry)}`,
    );
    record(
      "agent-row-without-snippet",
      facts.agentSnippet !== null &&
        facts.agentSnippet.previewVisible === false &&
        facts.agentSnippet.nameVisible === true,
      `agent snippet=${JSON.stringify(facts.agentSnippet)}`,
    );
    await mkdir(resolve(projectRoot, ".openbot-build", "sidebar-shell"), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify({ checks, facts }, null, 2)}\n`, "utf8");

    const failed = checks.filter((check) => !check.ok);
    logger.info(`sidebar shell checks: ${checks.length - failed.length}/${checks.length} passed`);
    assert.equal(failed.length, 0, `sidebar shell checks failed: ${failed.map((check) => check.name).join(", ")}`);
  } finally {
    if (storybook) storybook.kill();
  }
}

main().catch((error: unknown) => {
  logger.error(String(error instanceof Error ? error.message : error));
  process.exitCode = 1;
});
