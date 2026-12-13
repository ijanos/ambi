export function setupEditorSheet(handle: HTMLButtonElement, app: HTMLElement) {
  const sizes = ['collapsed', 'half', 'expanded'] as const;
  let index = 1;
  let startY = 0;
  let dragged = false;

  function setSize(next: number) {
    index = Math.max(0, Math.min(next, sizes.length - 1));
    app.setAttribute('data-sheet', sizes[index] ?? 'half');
    handle.textContent =
      ['Open editor', 'Expand editor', 'Collapse editor'][index] ?? 'Resize editor';
  }

  setSize(index);
  handle.addEventListener('pointerdown', (event) => {
    startY = event.clientY;
    dragged = false;
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointerup', (event) => {
    const delta = startY - event.clientY;
    dragged = Math.abs(delta) > 18;
    if (dragged) setSize(index + Math.sign(delta));
  });
  handle.addEventListener('click', (event) => {
    if (!dragged || event.detail === 0) setSize((index + 1) % sizes.length);
  });
}
