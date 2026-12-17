'use strict';

/* global document, window -- runs in the overlay page, not in Node */

const pill = document.getElementById('pill');
const fields = {
  label: document.getElementById('label'),
  timer: document.getElementById('timer'),
  hint: document.getElementById('hint'),
};

window.dotanotePill.onState((view) => {
  pill.dataset.state = view.state;
  for (const [name, element] of Object.entries(fields)) {
    element.textContent = view[name];
  }
  pill.classList.toggle('visible', view.visible);
});

const longPress = globalThis.dotanoteLongPress.createLongPress({
  onLongPress: () => {
    pill.classList.remove('pressing');
    window.dotanotePill.longPress();
  },
});

function endPress() {
  longPress.release();
  pill.classList.remove('pressing');
}

// The window is click-through except while the pointer is over the pill.
pill.addEventListener('mouseenter', () => window.dotanotePill.pointer(true));
pill.addEventListener('mouseleave', () => {
  endPress();
  window.dotanotePill.pointer(false);
});
pill.addEventListener('mousedown', (event) => {
  if (event.button !== 0) return;
  pill.classList.add('pressing');
  longPress.press(event.clientX, event.clientY);
});
pill.addEventListener('mousemove', (event) => {
  longPress.move(event.clientX, event.clientY);
});
pill.addEventListener('mouseup', endPress);
