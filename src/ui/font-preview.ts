import { FONT_OPTIONS, type FontId } from '../fonts/catalog.generated';
import { loadFont } from '../fonts/load-font';

const svgNamespace = 'http://www.w3.org/2000/svg';

export function openFontPreview(words: [string, FontId][], onSelect: (id: FontId) => void): void {
  const dialog = document.querySelector<HTMLDialogElement>('#font-preview');
  const body = document.querySelector('#font-preview-words');
  if (!dialog || !body || dialog.open) return;

  body.replaceChildren();
  dialog.showModal();
  for (const { id, label } of FONT_OPTIONS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.setAttribute('aria-label', `Apply ${label} to the first word`);
    card.addEventListener('click', () => {
      onSelect(id);
      dialog.close();
    });
    const heading = document.createElement('strong');
    heading.textContent = label;
    card.append(heading);
    body.append(card);
    for (const [word, selectedFont] of words) {
      const content = document.createElement('span');
      if (id === selectedFont) card.classList.add('selected-font');
      card.append(content);
      void renderWord(content, dialog, word, id);
    }
  }
}

async function renderWord(
  content: HTMLElement,
  dialog: HTMLDialogElement,
  word: string,
  fontId: FontId,
): Promise<void> {
  if (!word.trim()) {
    content.textContent = 'No word entered.';
    return;
  }
  content.textContent = 'Loading font…';
  try {
    const font = await loadFont(fontId);
    if (!content.isConnected || !dialog.open) return;
    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', word);
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '48');
    const group = document.createElementNS(svgNamespace, 'g');
    group.setAttribute('transform', 'scale(1,-1)');
    group.setAttribute('fill', 'currentColor');
    for (const shape of font.generateShapes(word, 100)) {
      const path = document.createElementNS(svgNamespace, 'path');
      const contours = [shape, ...shape.holes];
      path.setAttribute(
        'd',
        contours
          .map(
            (contour) =>
              'M' +
              contour
                .getPoints()
                .map((p) => `${p.x},${p.y}`)
                .join(' L') +
              'Z',
          )
          .join(' '),
      );
      path.setAttribute('fill-rule', 'nonzero');
      group.append(path);
    }
    svg.append(group);
    content.replaceChildren(svg);
    const { x, y, width, height } = group.getBBox();
    svg.setAttribute('viewBox', `${x - 3} ${-y - height - 3} ${width + 6} ${height + 6}`);
  } catch {
    content.textContent = 'Unable to preview this word.';
  }
}
