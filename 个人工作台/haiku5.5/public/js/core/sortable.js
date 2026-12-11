// HTML5 drag and drop for reordering items within a list and between lists.
// Items join a drag group (for example "tasks"). A drop zone accepts items from the same group.

let drag = null; // { id, group, fromKey }
let placeholder = null;

/** Makes `el` draggable. The element must carry data-id. */
export function makeDraggable(el, { id, group }) {
  el.draggable = true;
  el.addEventListener('dragstart', (event) => {
    const zone = el.closest('[data-drop-key]');
    drag = { id, group, fromKey: zone ? zone.dataset.dropKey : null };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    el.classList.add('is-dragging');
    document.body.classList.add('is-dragging');
  });
  el.addEventListener('dragend', endDrag);
}

/**
 * Turns `zone` into a drop target. onDrop receives { id, fromKey, toKey, index }
 * where index is the position among the zone's items, without the dragged item.
 */
export function makeDropZone(zone, { key, group, itemSelector, onDrop }) {
  zone.dataset.dropKey = key;

  zone.addEventListener('dragover', (event) => {
    if (!drag || drag.group !== group) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    zone.classList.add('is-drop-target');
    const index = indexAt(zone, itemSelector, event.clientY, drag.id);
    showPlaceholder(zone, itemSelector, index, drag.id);
  });

  zone.addEventListener('dragleave', (event) => {
    if (event.relatedTarget && zone.contains(event.relatedTarget)) return;
    zone.classList.remove('is-drop-target');
    if (placeholder && placeholder.parentNode === zone) placeholder.remove();
  });

  zone.addEventListener('drop', (event) => {
    if (!drag || drag.group !== group) return;
    event.preventDefault();
    const index = indexAt(zone, itemSelector, event.clientY, drag.id);
    const moved = drag;
    endDrag();
    onDrop({ id: moved.id, fromKey: moved.fromKey, toKey: key, index });
  });
}

function indexAt(zone, itemSelector, clientY, draggingId) {
  const items = [...zone.querySelectorAll(itemSelector)].filter((el) => el.dataset.id !== draggingId);
  for (let i = 0; i < items.length; i += 1) {
    const rect = items[i].getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) return i;
  }
  return items.length;
}

function showPlaceholder(zone, itemSelector, index, draggingId) {
  if (!placeholder) {
    placeholder = document.createElement('div');
    placeholder.className = 'drop-placeholder';
    placeholder.setAttribute('aria-hidden', 'true');
  }
  const items = [...zone.querySelectorAll(itemSelector)].filter((el) => el.dataset.id !== draggingId);
  const reference = items[index] ?? null;
  if (placeholder.nextSibling !== reference || placeholder.parentNode !== zone) {
    zone.insertBefore(placeholder, reference);
  }
}

export function endDrag() {
  drag = null;
  if (placeholder) placeholder.remove();
  placeholder = null;
  for (const el of document.querySelectorAll('.is-drop-target')) el.classList.remove('is-drop-target');
  for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging');
  document.body.classList.remove('is-dragging');
}
