const { app, BrowserWindow } = require("electron");

const url = process.argv[2];
const hardStop = setTimeout(() => {
  console.error("TIMEOUT");
  process.exit(3);
}, 660000);

const gather = async () => {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  try {
    await window.loadURL(url).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 8000));
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (window.isDestroyed()) throw new Error("window destroyed while polling");
      if (attempt === 0 || attempt === 40 || attempt === 80) {
        if (attempt === 0) {
          await window.webContents
            .executeJavaScript("try { localStorage.clear(); sessionStorage.clear(); } catch {}")
            .catch(() => undefined);
        }
        await window.loadURL(url).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
      const ready = await window.webContents
        .executeJavaScript("Boolean(document.querySelector('.app-left-column'))")
        .catch(() => false);
      if (ready === true) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (window.isDestroyed()) throw new Error("window destroyed before facts");
    const rendered = await window.webContents
      .executeJavaScript("Boolean(document.querySelector('.app-left-column'))")
      .catch(() => false);
    if (rendered !== true) throw new Error("the story did not render the shell column");
    return await window.webContents.executeJavaScript(`
      (() => {
        const read = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return { exists: false, order: 0 };
          const style = getComputedStyle(element);
          return {
            exists: true,
            order: Number(style.getPropertyValue("order")) || 0,
            borderRadius: style.borderRadius,
            borderTopWidth: style.borderTopWidth,
            backgroundColor: style.backgroundColor,
            backdropFilter: style.backdropFilter || style.webkitBackdropFilter || "none",
            flexDirection: style.flexDirection,
          };
        };
        const first = (selector) => {
          const parent = document.querySelector(selector);
          const child = parent instanceof Element ? parent.firstElementChild : null;
          if (!(child instanceof Element)) return null;
          const style = getComputedStyle(child);
          return { borderRadius: style.borderRadius, borderTopWidth: style.borderTopWidth };
        };
        const children = (selector) => {
          const parent = document.querySelector(selector);
          if (!(parent instanceof Element)) return null;
          const list = [...parent.children];
          const styled = list.filter((child) => {
            const style = getComputedStyle(child);
            return style.borderRadius === "999px" && style.borderTopWidth === "1px";
          });
          return { total: list.length, pill: styled.length };
        };
        const inset = (selector) => {
          const element = document.querySelector(selector);
          if (!(element instanceof Element)) return null;
          const rect = element.getBoundingClientRect();
          return {
            left: Math.round(rect.left),
            top: Math.round(rect.top),
            right: Math.round(window.innerWidth - rect.right),
            bottom: Math.round(window.innerHeight - rect.bottom),
          };
        };
        const footerButtons = (() => {
          const footer = document.querySelector(".app-left-footer");
          if (!(footer instanceof Element)) return null;
          const buttons = [...footer.querySelectorAll(".window-rail-button")].filter(
            (button) => button.getBoundingClientRect().width > 0,
          );
          const heights = new Set(buttons.map((button) => getComputedStyle(button).height));
          const odd = buttons
            .filter((button) => getComputedStyle(button).height !== "32px")
            .map((button) => button.className.slice(0, 120) + " | " + getComputedStyle(button).height);
          const gaps = [];
          const rows = new Map();
          for (const button of buttons) {
            const rect = button.getBoundingClientRect();
            const top = Math.round(rect.top);
            if (!rows.has(top)) rows.set(top, []);
            rows.get(top).push(rect);
          }
          for (const row of rows.values()) {
            row.sort((a, b) => a.left - b.left);
            for (let i = 1; i < row.length; i += 1) gaps.push(Math.round(row[i].left - row[i - 1].right));
          }
          const minGap = gaps.length ? Math.min(...gaps) : null;
          return { count: buttons.length, uniform: heights.size <= 1, heights: [...heights], odd, minGap, rows: rows.size };
        })();
        const ringGeometry = (() => {
          const rings = [...document.querySelectorAll(".window-rail-usage-ring")];
          if (rings.length === 0) return null;
          const sizes = new Set(
            rings.map((ring) => {
              const box = ring.getBoundingClientRect();
              return Math.round(Math.max(box.width, box.height));
            }),
          );
          const clipped = rings.filter((ring) => {
            const box = ring.getBoundingClientRect();
            const parent = ring.closest(".window-rail-button");
            if (!(parent instanceof Element)) return false;
            const parentBox = parent.getBoundingClientRect();
            return box.width > parentBox.width + 0.5 || box.height > parentBox.height + 0.5;
          }).length;
          return { count: rings.length, sizes: [...sizes], clipped };
        })();
        const agentSnippet = (() => {
          const row = document.querySelector(".app-left-column .agent-row");
          const preview = row?.querySelector(".agent-row-preview");
          const name = row?.querySelector(".agent-row-name");
          if (!(row instanceof Element)) return null;
          return {
            previewVisible: preview instanceof Element ? getComputedStyle(preview).display !== "none" : false,
            nameVisible: name instanceof Element ? getComputedStyle(name).display !== "none" && name.getBoundingClientRect().width > 0 : false,
          };
        })();
        const settingsHidden = (() => {
          const frame = document.querySelector(".app-frame");
          const column = document.querySelector(".app-left-column");
          if (!(frame instanceof Element) || !(column instanceof Element)) return null;
          const previous = frame.getAttribute("data-window-page-kind");
          frame.setAttribute("data-window-page-kind", "settings");
          const hidden = getComputedStyle(column).visibility === "hidden";
          if (previous === null) frame.removeAttribute("data-window-page-kind");
          else frame.setAttribute("data-window-page-kind", previous);
          return hidden;
        })();
        return {
          leftColumn: read(".app-left-column"),
          footer: read(".app-left-footer"),
          usageGroup: read(".window-rail-usage-group"),
          featuresGroup: read(".app-left-footer > .window-rail > .window-rail-group"),
          addButton: read(".sidebar-new-button"),
          headerActions: read(".conversation-header-actions"),
          headerActionsFirstChild: first(".conversation-header-actions"),
          headerActionPills: children(".conversation-header-actions"),
          noBlur: document.documentElement.hasAttribute("data-openbot-no-blur"),
          canvas: getComputedStyle(document.body).backgroundColor,
          overflowChip: [...document.querySelectorAll(".window-rail-usage-group *")].some(
            (element) => element.textContent?.trim().startsWith("+"),
          ),
          leftColumnInset: inset(".app-left-column"),
          darwin: Boolean(document.querySelector(".app-frame-platform-darwin")),
          railLogo: document.querySelector(".app-left-footer .window-rail-logo, .app-left-footer .window-rail-logo-link") !== null,
          footerButtons,
          ringGeometry,
          agentSnippet,
          settingsHidden,
        };
      })()
    `);
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
};

app.whenReady().then(async () => {
  let facts = null;
  let lastError = null;
  for (let attempt = 0; attempt < 3 && facts === null; attempt += 1) {
    try {
      facts = await gather();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  if (facts === null) {
    console.error(`GATHER_FAILED: ${lastError}`);
    process.exit(4);
  }
  process.stdout.write(`SIDEBAR_SHELL_FACTS:${JSON.stringify(facts)}\n`);
  clearTimeout(hardStop);
  process.exit(0);
});
