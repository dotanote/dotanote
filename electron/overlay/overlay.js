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
