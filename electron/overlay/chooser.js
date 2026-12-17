'use strict';

/* global document, window, Element -- runs in the chooser page, not in Node */

const slots = document.getElementById('slots');

function buildSlot(slot, layout) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'slot';
  element.dataset.position = slot.position;
  element.dataset.current = String(slot.position === layout.current);
  element.style.left = `${slot.x}px`;
  element.style.top = `${slot.y}px`;
  element.style.width = `${slot.width}px`;
  element.style.height = `${slot.height}px`;

  const indicator = document.createElement('span');
  indicator.className = 'indicator';
  const text = document.createElement('span');
  text.textContent = layout.sample;
  element.append(indicator, text);

  if (slot.position === layout.current) {
    const tag = document.createElement('span');
    tag.className = 'current-tag';
    tag.textContent = 'current';
    element.append(tag);
  }

  return element;
}

window.dotanoteChooser.onLayout((layout) => {
  slots.replaceChildren(...layout.slots.map((slot) => buildSlot(slot, layout)));
});

document.addEventListener('click', (event) => {
  const slot = event.target instanceof Element ? event.target.closest('[data-position]') : null;
  if (slot) window.dotanoteChooser.choose(slot.dataset.position);
  else window.dotanoteChooser.cancel();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.dotanoteChooser.cancel();
});
