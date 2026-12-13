import { type AppState, toRenderSettings } from '../app-state';
import type { FontId } from '../fonts/catalog.generated';
import { isFontId } from '../fonts/catalog.generated';
import type { CameraMode, MaterialMode } from '../types';
import { assertSameLength, assertWordsPresent, normalizeWord } from '../word-pairs';

export type WordValidation = {
  normalizedWordLeft: string;
  normalizedWordRight: string;
  leftCount: number;
  rightCount: number;
  isValid: boolean;
  message: string;
};

export type FontOption = {
  id: FontId;
  label: string;
};

type ControlsPanelOptions = {
  defaultWordLeft: string;
  defaultWordRight: string;
  defaultFontId: FontId;
  fontOptions: readonly FontOption[];
};

function requireElement<T extends Element>(selector: string, ctor: new (...args: never[]) => T): T {
  const element = document.querySelector(selector);
  if (!element) {
    throw new Error(`Required element not found: ${selector}`);
  }
  if (!(element instanceof ctor)) {
    throw new Error(`Element "${selector}" is ${element.constructor.name}, expected ${ctor.name}`);
  }
  return element as T;
}

// Keep slider values in the integer units used by shared links.
function bindRange(range: HTMLInputElement, scale: number) {
  const field = requireElement(`#${range.id}-value`, HTMLInputElement);
  field.min = String(Number(range.min) / scale);
  field.max = String(Number(range.max) / scale);
  field.step = String(Number(range.step) / scale);
  const sync = () => {
    const fraction =
      (range.valueAsNumber - Number(range.min)) / (Number(range.max) - Number(range.min));
    range.style.setProperty('--fill', `${fraction * 100}%`);
    field.disabled = range.disabled;
    field.value = (range.valueAsNumber / scale).toFixed(scale === 1 ? 0 : 1);
    range.setAttribute('aria-valuetext', scale === 1 ? `${field.value} degrees` : field.value);
  };
  range.addEventListener('input', sync);
  field.addEventListener('change', () => {
    const previous = range.value;
    if (Number.isFinite(field.valueAsNumber))
      range.valueAsNumber = Math.round(field.valueAsNumber * scale);
    sync();
    if (range.value !== previous) {
      range.dispatchEvent(new Event('input'));
      range.dispatchEvent(new Event('change'));
    }
  });
  field.addEventListener('blur', sync);
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      field.blur();
    }
  });
  return sync;
}

function formatWordLabel(baseLabel: string, letterCount: number): string {
  const unit = letterCount === 1 ? 'letter' : 'letters';
  return `${baseLabel} (${letterCount} ${unit})`;
}

function parseCameraMode(value: string): CameraMode {
  return value === 'orthographic' ? 'orthographic' : 'perspective';
}

function parseMaterialMode(value: string): MaterialMode {
  if (value === 'normal-vectors') return 'normal-vectors';
  if (value === 'wireframe') return 'wireframe';
  return 'base-color';
}

function parseFontId(value: string, fallbackFontId: FontId): FontId {
  return isFontId(value) ? value : fallbackFontId;
}

export class ControlsPanel {
  #wordLeftInput: HTMLInputElement;
  #wordRightInput: HTMLInputElement;
  #wordLeftLabel: HTMLLabelElement;
  #wordRightLabel: HTMLLabelElement;
  #wordAngleInput: HTMLInputElement;
  #letterSpacingInput: HTMLInputElement;
  #fontSelectLeft: HTMLSelectElement;
  #fontSelectRight: HTMLSelectElement;
  #cameraModeSelect: HTMLSelectElement;
  #materialModeSelect: HTMLSelectElement;
  #downloadStlButton: HTMLButtonElement;
  #shareButton: HTMLButtonElement;
  #validationMessage: HTMLDivElement;
  #normalizeHeightInput: HTMLInputElement;
  #baseEnabledInput: HTMLInputElement;
  #baseHeightInput: HTMLInputElement;

  #options: ControlsPanelOptions;
  #syncing = false;
  #syncRanges: () => void;
  #mixedCaseWarning: HTMLDivElement;
  #geometryWarning: HTMLDivElement;

  constructor(options: ControlsPanelOptions) {
    this.#options = options;

    requireElement('#controls-form', HTMLFormElement).addEventListener('submit', (event) =>
      event.preventDefault(),
    );
    this.#wordLeftInput = requireElement('#word1', HTMLInputElement);
    this.#wordRightInput = requireElement('#word2', HTMLInputElement);
    this.#wordLeftLabel = requireElement('#word1-label', HTMLLabelElement);
    this.#wordRightLabel = requireElement('#word2-label', HTMLLabelElement);
    this.#wordAngleInput = requireElement('#word-angle', HTMLInputElement);
    this.#letterSpacingInput = requireElement('#letter-spacing', HTMLInputElement);
    this.#fontSelectLeft = requireElement('#font-selector', HTMLSelectElement);
    this.#fontSelectRight = requireElement('#font-selector-2', HTMLSelectElement);
    this.#cameraModeSelect = requireElement('#camera-mode', HTMLSelectElement);
    this.#materialModeSelect = requireElement('#material-mode', HTMLSelectElement);
    this.#downloadStlButton = requireElement('#download-stl-btn', HTMLButtonElement);
    this.#shareButton = requireElement('#share-btn', HTMLButtonElement);
    this.#validationMessage = requireElement('#validation-message', HTMLDivElement);
    this.#normalizeHeightInput = requireElement('#normalize-height', HTMLInputElement);
    this.#baseEnabledInput = requireElement('#base-enabled', HTMLInputElement);
    this.#baseHeightInput = requireElement('#base-height', HTMLInputElement);

    this.#wordLeftInput.value = options.defaultWordLeft;
    this.#wordRightInput.value = options.defaultWordRight;
    this.#setFontOptions(this.#fontSelectLeft, options.fontOptions, options.defaultFontId);
    this.#setFontOptions(this.#fontSelectRight, options.fontOptions, options.defaultFontId);
    const sameFontOption = document.createElement('option');
    sameFontOption.value = '__same__';
    sameFontOption.textContent = 'Same as Word 1';
    this.#fontSelectRight.prepend(sameFontOption);
    this.#fontSelectRight.value = '__same__';

    const syncAngle = bindRange(this.#wordAngleInput, 1);
    const syncSpacing = bindRange(this.#letterSpacingInput, 10);
    const syncHeight = bindRange(this.#baseHeightInput, 10);
    this.#syncRanges = () => {
      syncAngle();
      syncSpacing();
      syncHeight();
    };

    requireElement('#font-preview-btn', HTMLButtonElement).addEventListener('click', async () => {
      const { openFontPreview } = await import('./font-preview');
      const state = this.getState();
      const { fontIdLeft, fontIdRight } = toRenderSettings(state);
      openFontPreview(
        [
          [state.wordLeft, fontIdLeft],
          [state.wordRight, fontIdRight],
        ],
        (fontId) => {
          if (fontId === fontIdLeft) return;
          this.#fontSelectLeft.value = fontId;
          this.#fontSelectLeft.dispatchEvent(new Event('change', { bubbles: true }));
        },
      );
    });

    // Glyph viewer buttons
    const glyphBtn1 = document.getElementById('glyph-btn-1');
    const glyphBtn2 = document.getElementById('glyph-btn-2');
    glyphBtn1?.addEventListener('click', async () => {
      const { openGlyphViewer } = await import('./glyph-viewer');
      const { fontIdLeft: fontId } = toRenderSettings(this.getState());
      openGlyphViewer(fontId);
    });
    glyphBtn2?.addEventListener('click', async () => {
      const { openGlyphViewer } = await import('./glyph-viewer');
      const { fontIdRight } = toRenderSettings(this.getState());
      openGlyphViewer(fontIdRight);
    });

    // Base height visibility
    this.#baseEnabledInput.addEventListener('change', () => this.#updateBaseHeightVisibility());
    this.#updateBaseHeightVisibility();

    // Mixed case warning — shown when either word mixes upper/lower case letters
    this.#mixedCaseWarning = document.createElement('div');
    this.#mixedCaseWarning.className = 'validation-message';
    // biome-ignore lint/complexity/useLiteralKeys: noPropertyAccessFromIndexSignature requires bracket notation for DOMStringMap
    this.#mixedCaseWarning.dataset['state'] = 'warning';
    this.#mixedCaseWarning.setAttribute('aria-live', 'polite');
    this.#mixedCaseWarning.textContent =
      'Mixing uppercase and lowercase letters can produce uneven glyphs — 3D height is determined by the smallest letter.';
    this.#mixedCaseWarning.hidden = true;
    this.#validationMessage.insertAdjacentElement('afterend', this.#mixedCaseWarning);

    // Geometry warning element — created once, shown/hidden as needed
    this.#geometryWarning = document.createElement('div');
    this.#geometryWarning.className = 'validation-message';
    // biome-ignore lint/complexity/useLiteralKeys: noPropertyAccessFromIndexSignature requires bracket notation for DOMStringMap
    this.#geometryWarning.dataset['state'] = 'warning';
    this.#geometryWarning.setAttribute('aria-live', 'polite');
    this.#geometryWarning.hidden = true;
    this.#mixedCaseWarning.insertAdjacentElement('afterend', this.#geometryWarning);
  }

  // ── Public API ──────────────────────────────────────────────────

  syncValidation(): WordValidation {
    const validation = this.#updateValidationUI(
      this.#validateWords(this.#wordLeftInput.value, this.#wordRightInput.value),
    );

    const mixedCase = this.#hasMixedCasePair(
      validation.normalizedWordLeft,
      validation.normalizedWordRight,
    );
    this.#mixedCaseWarning.hidden = !mixedCase;

    return validation;
  }

  getState(): AppState {
    return {
      wordLeft: this.#wordLeftInput.value,
      wordRight: this.#wordRightInput.value,
      wordAngle: Number(this.#wordAngleInput.value),
      letterSpacing: Number(this.#letterSpacingInput.value),
      fontIdLeft: parseFontId(this.#fontSelectLeft.value, this.#options.defaultFontId),
      fontIdRight:
        this.#fontSelectRight.value === '__same__'
          ? '__same__'
          : parseFontId(this.#fontSelectRight.value, this.#options.defaultFontId),
      normalizeHeight: this.#normalizeHeightInput.checked,
      baseEnabled: this.#baseEnabledInput.checked,
      baseHeight: Number(this.#baseHeightInput.value),
      cameraMode: parseCameraMode(this.#cameraModeSelect.value),
      materialMode: parseMaterialMode(this.#materialModeSelect.value),
    };
  }

  applyState(state: AppState): void {
    this.#wordLeftInput.value = state.wordLeft;
    this.#wordRightInput.value = state.wordRight;
    this.#wordAngleInput.value = String(state.wordAngle);
    this.#letterSpacingInput.value = String(state.letterSpacing);
    this.#fontSelectLeft.value = state.fontIdLeft;
    this.#fontSelectRight.value = state.fontIdRight;
    this.#normalizeHeightInput.checked = state.normalizeHeight;
    this.#baseEnabledInput.checked = state.baseEnabled;
    this.#baseHeightInput.value = String(state.baseHeight);
    this.#cameraModeSelect.value = state.cameraMode;
    this.#materialModeSelect.value = state.materialMode;
    this.#updateBaseHeightVisibility();
    this.syncValidation();
  }

  setWords(left: string, right: string): void {
    this.#wordLeftInput.value = left;
    this.#wordRightInput.value = right;
  }

  onLogoClick(handler: () => void): void {
    const logoImg = document.querySelector<HTMLImageElement>('.sidebar img[alt="Ambi logo"]');
    logoImg?.addEventListener('click', handler);
  }

  setActionButtonsDisabled(isDisabled: boolean, generating = false): void {
    this.#downloadStlButton.ariaBusy = String(generating);
    this.#downloadStlButton.disabled = isDisabled;
    this.#shareButton.disabled = isDisabled;
  }

  showGeometryWarnings(
    floaterPairs: string[],
    descenderPairs: string[],
    elevatedPairs: string[],
  ): void {
    const parts: string[] = [];
    if (floaterPairs.length > 0) {
      const label = floaterPairs.length === 1 ? 'pair' : 'pairs';
      parts.push(`floating geometry in ${label} ${floaterPairs.join(', ')}`);
    }
    if (descenderPairs.length > 0) {
      parts.push(`descenders below baseline in ${descenderPairs.join(', ')}`);
    }
    if (elevatedPairs.length > 0) {
      parts.push(`glyphs floating above baseline in ${elevatedPairs.join(', ')}`);
    }
    if (parts.length > 0) {
      this.#geometryWarning.textContent = `${parts.join('; ')}. Result may not 3D print as expected.`;
      this.#geometryWarning.hidden = false;
    } else {
      this.#geometryWarning.hidden = true;
    }
  }

  onWordsChange(handler: () => void): void {
    const syncSpaces = (source: HTMLInputElement, target: HTMLInputElement) => {
      const sourceChars = Array.from(source.value);
      let targetValue = target.value;

      // Walk source from right to left so earlier indices are stable across
      // insertions and deletions in the single pass.
      let cursorOffset = 0;
      for (let i = Math.min(sourceChars.length, targetValue.length) - 1; i >= 0; i--) {
        const srcSpace = sourceChars[i] === ' ';
        const tgtSpace = targetValue[i] === ' ';

        if (srcSpace && !tgtSpace) {
          targetValue = `${targetValue.slice(0, i)} ${targetValue.slice(i)}`;
          if (i <= (target.selectionStart ?? 0)) cursorOffset++;
        } else if (!srcSpace && tgtSpace) {
          targetValue = targetValue.slice(0, i) + targetValue.slice(i + 1);
          if (i < (target.selectionStart ?? 0)) cursorOffset--;
        }
      }

      if (targetValue !== target.value) {
        this.#syncing = true;
        try {
          const selStart = (target.selectionStart ?? 0) + cursorOffset;
          const selEnd = (target.selectionEnd ?? 0) + cursorOffset;
          target.value = targetValue;
          target.setSelectionRange(selStart, selEnd);
        } finally {
          this.#syncing = false;
        }
      }
    };

    this.#wordLeftInput.addEventListener('input', () => {
      // biome-ignore lint/suspicious/noUnnecessaryConditions: guard prevents re-entrant sync
      if (this.#syncing) return;
      syncSpaces(this.#wordLeftInput, this.#wordRightInput);
      handler();
    });
    this.#wordRightInput.addEventListener('input', () => {
      // biome-ignore lint/suspicious/noUnnecessaryConditions: guard prevents re-entrant sync
      if (this.#syncing) return;
      syncSpaces(this.#wordRightInput, this.#wordLeftInput);
      handler();
    });
  }

  onGeometryInput(handler: () => void): void {
    this.#letterSpacingInput.addEventListener('input', handler);
    this.#wordAngleInput.addEventListener('input', handler);
    this.#normalizeHeightInput.addEventListener('input', handler);
    this.#baseEnabledInput.addEventListener('input', handler);
    this.#baseHeightInput.addEventListener('input', handler);
  }

  onGeometryChange(handler: () => void): void {
    this.#letterSpacingInput.addEventListener('change', handler);
    this.#wordAngleInput.addEventListener('change', handler);
    this.#fontSelectLeft.addEventListener('change', handler);
    this.#fontSelectRight.addEventListener('change', handler);
    this.#normalizeHeightInput.addEventListener('change', handler);
    this.#baseEnabledInput.addEventListener('change', handler);
    this.#baseHeightInput.addEventListener('change', handler);
  }

  onCameraModeChange(handler: (cameraMode: CameraMode) => void): void {
    this.#cameraModeSelect.addEventListener('change', () => {
      handler(parseCameraMode(this.#cameraModeSelect.value));
    });
  }

  onMaterialModeChange(handler: (materialMode: MaterialMode) => void): void {
    this.#materialModeSelect.addEventListener('change', () => {
      handler(parseMaterialMode(this.#materialModeSelect.value));
    });
  }

  onDownload(handler: () => void): void {
    this.#downloadStlButton.addEventListener('click', handler);
  }

  onShare(handler: () => void): void {
    this.#shareButton.addEventListener('click', handler);
  }

  // ── Private helpers ─────────────────────────────────────────────

  #setFontOptions(
    fontSelect: HTMLSelectElement,
    fontOptions: readonly FontOption[],
    defaultFontId: FontId,
  ): void {
    fontSelect.replaceChildren(
      ...fontOptions.map((fontOption) => {
        const optionElement = document.createElement('option');
        optionElement.value = fontOption.id;
        optionElement.textContent = fontOption.label;
        return optionElement;
      }),
    );
    fontSelect.value = defaultFontId;
  }

  #hasMixedCasePair(left: string, right: string): boolean {
    const len = Math.min(left.length, right.length);
    for (let i = 0; i < len; i++) {
      // biome-ignore lint/style/noNonNullAssertion: bounded by Math.min
      const l = left[i]!;
      // biome-ignore lint/style/noNonNullAssertion: bounded by Math.min
      const r = right[i]!;
      const lUpper = l >= 'A' && l <= 'Z';
      const lLower = l >= 'a' && l <= 'z';
      const rUpper = r >= 'A' && r <= 'Z';
      const rLower = r >= 'a' && r <= 'z';
      if ((lUpper && rLower) || (lLower && rUpper)) {
        return true;
      }
    }
    return false;
  }

  #validateWords(wordLeft: string, wordRight: string): WordValidation {
    const normalizedWordLeft = normalizeWord(wordLeft);
    const normalizedWordRight = normalizeWord(wordRight);
    const leftCount = Array.from(normalizedWordLeft).length;
    const rightCount = Array.from(normalizedWordRight).length;

    try {
      assertWordsPresent(normalizedWordLeft, normalizedWordRight);
      assertSameLength(normalizedWordLeft, normalizedWordRight);

      return {
        normalizedWordLeft,
        normalizedWordRight,
        leftCount,
        rightCount,
        isValid: true,
        message: '',
      };
    } catch (error) {
      const difference = Math.abs(leftCount - rightCount);
      return {
        normalizedWordLeft,
        normalizedWordRight,
        leftCount,
        rightCount,
        isValid: false,
        message:
          leftCount && rightCount && leftCount !== rightCount
            ? `Add ${difference} ${difference === 1 ? 'letter' : 'letters'} to Word ${leftCount < rightCount ? 1 : 2} to match lengths.`
            : error instanceof Error
              ? error.message
              : 'Invalid words.',
      };
    }
  }

  #updateValidationUI(validation: WordValidation): WordValidation {
    this.#wordLeftLabel.textContent = formatWordLabel('Word 1', validation.leftCount);
    this.#wordRightLabel.textContent = formatWordLabel('Word 2', validation.rightCount);

    this.#wordLeftInput.classList.toggle('is-invalid', !validation.isValid);
    this.#wordRightInput.classList.toggle('is-invalid', !validation.isValid);
    this.#wordLeftInput.setAttribute('aria-invalid', String(!validation.isValid));
    this.#wordRightInput.setAttribute('aria-invalid', String(!validation.isValid));

    this.#validationMessage.textContent = validation.message;
    // biome-ignore lint/complexity/useLiteralKeys: noPropertyAccessFromIndexSignature requires bracket notation for DOMStringMap
    this.#validationMessage.dataset['state'] = validation.isValid ? 'ready' : 'error';

    return validation;
  }

  #updateBaseHeightVisibility(): void {
    const isEnabled = this.#baseEnabledInput.checked;
    this.#baseHeightInput.disabled = !isEnabled;
    this.#syncRanges();
    const baseHeightGroup = document.getElementById('base-height-group');
    if (baseHeightGroup) {
      baseHeightGroup.style.opacity = isEnabled ? '1' : '0.5';
    }
  }
}
