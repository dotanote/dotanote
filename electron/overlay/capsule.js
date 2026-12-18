'use strict';

/* global document -- runs in the overlay and chooser pages, not in Node */

/**
 * Builds the capsule of the recording pill inside an element and returns the
 * function that draws a view in it. Shared by the live pill and the position
 * samples, so both look the same.
 *
 * A plain script, because the sandboxed pages cannot require files. Text is
 * only ever written with textContent.
 */
(function defineCapsule() {
  const BAR_COUNT = 9;

  function span(className) {
    const element = document.createElement('span');
    element.className = className;
    return element;
  }

  function mount(host) {
    host.classList.add('capsule');

    const language = span('capsule-lang');
    const dot = span('capsule-dot');
    const timer = span('capsule-timer');
    const live = span('capsule-live');
    live.append(dot, timer);
    const label = span('capsule-label');
    const bars = span('capsule-bars');
    const barElements = Array.from({ length: BAR_COUNT }, () => span('capsule-bar'));
    bars.append(...barElements);
    const hint = span('capsule-hint');

    host.replaceChildren(language, live, label, bars, hint);

    return function render(view) {
      host.dataset.state = view.state;
      language.textContent = view.language;
      timer.textContent = view.timer;
      label.textContent = view.label;
      hint.textContent = view.hint;
      barElements.forEach((bar, index) => {
        const height = view.bars[index];
        bar.style.height = height === undefined ? '' : `${height}px`;
      });
    };
  }

  globalThis.dotanoteCapsule = { mount };
})();
