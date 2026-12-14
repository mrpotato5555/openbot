const { app, BrowserWindow } = require("electron");

const url = process.argv[2];
const hardStop = setTimeout(() => process.exit(2), 120000);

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

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  await window.loadURL(url).catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 8000));
  for (let attempt = 0; attempt < 180; attempt += 1) {
    const ready = await window.webContents.executeJavaScript("Boolean(document.querySelector('.app-left-column'))");
    if (ready === true) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  for (let attempt = 0; attempt < 180; attempt += 1) {
    const ready = await window.webContents.executeJavaScript("Boolean(document.querySelector('.app-left-column'))");
    if (ready === true) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const facts = await window.webContents.executeJavaScript(`
    (() => {
      const read = ${read.toString()};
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
      };
    })()
  `);
  process.stdout.write(`SIDEBAR_SHELL_FACTS:${JSON.stringify(facts)}\n`);
  clearTimeout(hardStop);
  process.exit(0);
});
