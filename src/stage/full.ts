/**
 * Gives a stage the whole screen, and puts it back in the page. Where a browser
 * cannot, as on an iPhone, or will not, the stage still fills the window.
 */
export function fullScreen(stage: HTMLElement) {
  /** Where the page was scrolled to when the game took over the screen. */
  let pageAt = 0;
  /** The browser was asked for the page back, and has not said yet that it did so. */
  let leaving = false;
  function giveBack() {
    leaving = true;
    return document.exitFullscreen().catch(() => void (leaving = false));
  }
  return {
    enter() {
      if (!stage.hasAttribute('data-full')) pageAt = scrollY;
      stage.toggleAttribute('data-full', true);
      if ((document.fullscreenElement && !leaving) || !stage.requestFullscreen) return;
      stage
        .requestFullscreen({ navigationUI: 'hide' })
        // The game may have been quit while the browser was about it.
        .then(() => (stage.hasAttribute('data-full') ? undefined : giveBack()))
        .catch(() => {});
    },
    /**
     * Whether the screen was given back because of `leave`. The browser can tell of
     * it so late that the next game has begun, which it must not pause.
     */
    leftAsAsked() {
      const asked = leaving;
      leaving = false;
      return asked;
    },
    leave(scrollBack = true) {
      if (!stage.hasAttribute('data-full')) return;
      stage.removeAttribute('data-full');
      if (document.fullscreenElement === stage) void giveBack();
      if (scrollBack) scrollTo({ top: pageAt, behavior: 'instant' });
    },
  };
}
