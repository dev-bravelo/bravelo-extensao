const RETRY_MS = 300;

/** Chrome can activate a background window when native input opens a page.
 * Restore a previously focused Chrome window only for an observed task popup.
 * This is recovery after activation, not a guarantee against transient focus.
 * Never activate Chrome when the user was working in another application.
 * Bravelo: a minimized task window goes back down wherever the user was; that selects no tab and activates nothing. */
export function watchPopupFocus(windowId: number, memory: { windowLowered?: boolean } = {}) {
  const windows = globalThis.chrome?.windows;
  if (!windows?.getAll) return { arm() {}, async finish(_restore: () => boolean) {} };
  let focused = -1;
  let revision = 0;
  let state: chrome.windows.Window["state"];
  let before: { focused: number; state: typeof state } | undefined;
  let userSwitched = false;
  let taskActivated = false;
  /** macOS ignores a minimize sent while the window still animates up, so ask once more. No further: with Stage Manager
   * on, Chrome reports "maximized" even after the window is gone (measured on 15/12/2026). */
  const lower = async () => {
    memory.windowLowered = true;
    for (const wait of [0, RETRY_MS]) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      const now = (await windows.get(windowId)).state;
      if (!now || now === "minimized") return;
      await windows.update(windowId, { state: "minimized" });
    }
  };
  const onFocus = (id: number) => {
    // Some Linux window managers emit WINDOW_ID_NONE between Chrome windows.
    // An activation followed by WINDOW_ID_NONE needs a fresh focus check.
    if (before && id === windowId) taskActivated = true;
    if (before && id >= 0 && id !== windowId && id !== focused) userSwitched = true;
    focused = id;
    revision++;
  };
  const onBounds = (window: chrome.windows.Window) => {
    if (window.id === windowId) state = window.state;
  };
  windows.onFocusChanged?.addListener(onFocus);
  // Firefox does not implement `windows.onBoundsChanged`.
  windows.onBoundsChanged?.addListener(onBounds);
  void windows
    .getAll()
    .then((all) => {
      if (revision === 0) focused = all.find((window) => window.focused)?.id ?? -1;
      state ??= all.find((window) => window.id === windowId)?.state;
    })
    .catch(() => {});
  return {
    arm() {
      // Missing focus disables recovery. Reading window state must not delay
      // input dispatch or extend the popup observation interval.
      before ??= { focused, state };
    },
    async finish(restore: () => boolean) {
      try {
        // The person is looking at the task window: it is theirs to move.
        if (before?.focused === windowId) memory.windowLowered = false;
        if (before && (before.state === "minimized" || memory.windowLowered)) {
          if (restore()) await lower();
          return;
        }
        if (
          !restore() ||
          !before ||
          userSwitched ||
          before.focused < 0 ||
          before.focused === windowId ||
          !taskActivated ||
          (focused !== windowId && focused !== -1)
        )
          return;
        const expected = revision;
        const previous = await windows.get(before.focused).catch(() => undefined);
        if (!previous || expected !== revision || !restore()) return;
        if (focused === -1) {
          const task = await windows.get(windowId).catch(() => undefined);
          if (!task?.focused || expected !== revision || !restore()) return;
        }
        await windows.update(before.focused, { focused: true });
      } catch (error) {
        console.debug("[bsk] could not restore focus after task popup", error);
      } finally {
        windows.onFocusChanged?.removeListener(onFocus);
        windows.onBoundsChanged?.removeListener(onBounds);
      }
    },
  };
}
