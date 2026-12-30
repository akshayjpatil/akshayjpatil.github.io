/**
 * Gives a stage the whole screen, and puts it back in the page. Where a browser
 * cannot, as on an iPhone, or will not, the stage still fills the window.
 */
export function fullScreen(stage: HTMLElement) {
  /** Where the page was scrolled to when the game took over the screen. */
  let pageAt = 0;
  return {
    enter() {
      if (!stage.hasAttribute('data-full')) pageAt = scrollY;
      stage.toggleAttribute('data-full', true);
      if (document.fullscreenElement || !stage.requestFullscreen) return;
      stage
        .requestFullscreen({ navigationUI: 'hide' })
        // The game may have been quit while the browser was about it.
        .then(() => (stage.hasAttribute('data-full') ? undefined : document.exitFullscreen()))
        .catch(() => {});
    },
    leave(scrollBack = true) {
      if (!stage.hasAttribute('data-full')) return;
      stage.removeAttribute('data-full');
      if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {});
      if (scrollBack) scrollTo({ top: pageAt, behavior: 'instant' });
    },
  };
}
