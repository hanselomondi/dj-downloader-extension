// Thin Chrome glue — covered by e2e/, excluded from unit coverage (see vitest.config.ts).
export default defineBackground(() => {
  // Clicking the toolbar icon opens the side panel.
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});
