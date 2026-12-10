// Polyfill Symbol.dispose at the absolute entry point for all browser environments (like Safari)
if (typeof Symbol !== 'undefined' && !Symbol.dispose) {
  Object.defineProperty(Symbol, 'dispose', {
    value: Symbol.for('Symbol.dispose'),
    configurable: false,
    enumerable: false,
    writable: false,
  });
}

import { geometryFingerprint, toRenderSettings } from './app-state';
import { EASTER_EGG_PAIRS } from './easter-egg-pairs';
import { DEFAULT_FONT_ID, FONT_OPTIONS } from './fonts/catalog.generated';
import type { RenderingRuntime } from './rendering/runtime';
import { ControlsPanel } from './ui/controls-panel';
import { decodeState, encodeState } from './url-state';

const DEFAULT_WORD_LEFT = 'HELLO';
const DEFAULT_WORD_RIGHT = 'WORLD';

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    return !!gl;
  } catch {
    return false;
  }
}

function showWebGlUnavailableWarning(container: HTMLElement): void {
  const loader = container.querySelector('#viewer-loader');
  loader?.remove();

  const warning = document.createElement('div');
  warning.className = 'viewer-loader';
  warning.setAttribute('role', 'alert');
  warning.setAttribute('aria-label', 'WebGL unavailable');
  warning.innerHTML =
    '<p>JavaScript is enabled, but WebGL is not available. WebGL is required for this application.</p>';
  container.append(warning);

  container.classList.remove('is-ready');
  container.setAttribute('aria-busy', 'false');
}

async function main() {
  let disposeRenderingRuntime: (() => void) | undefined;

  try {
    const viewerContainer = document.getElementById('viewer');
    if (!viewerContainer) {
      throw new Error('Viewer container not found');
    }

    if (!isWebGLAvailable()) {
      showWebGlUnavailableWarning(viewerContainer);
      return;
    }

    const controlsPanel = new ControlsPanel({
      defaultWordLeft: DEFAULT_WORD_LEFT,
      defaultWordRight: DEFAULT_WORD_RIGHT,
      defaultFontId: DEFAULT_FONT_ID,
      fontOptions: FONT_OPTIONS,
    });

    const defaultUrlState = controlsPanel.getState();
    controlsPanel.applyState(decodeState(location.hash, defaultUrlState));

    let renderingRuntimePromise: Promise<RenderingRuntime> | undefined;

    let lastBasename: string | undefined;
    let lastRenderedFingerprint: string | undefined;

    const getRenderingRuntime = () => {
      if (!renderingRuntimePromise) {
        renderingRuntimePromise = import('./rendering/runtime').then(
          async ({ createRenderingRuntime }) => {
            const runtime = await createRenderingRuntime(viewerContainer);
            disposeRenderingRuntime = runtime.dispose;
            return runtime;
          },
        );
      }

      return renderingRuntimePromise;
    };

    const getFileBasename = (left: string, right: string): string =>
      `${left}_${right}`.replace(/[^\p{L}\p{N}_-]+/gu, '_');

    let activeRender: AbortController | undefined;
    let typingTimer: number | undefined;

    const syncActionState = () => {
      const { isValid } = controlsPanel.syncValidation();
      const needsRender = geometryFingerprint(controlsPanel.getState()) !== lastRenderedFingerprint;
      controlsPanel.setActionButtonsDisabled(
        !isValid || needsRender || !!activeRender,
        !!activeRender,
      );
      return isValid && needsRender;
    };

    const renderFromInputs = async (skipHashWrite = false) => {
      window.clearTimeout(typingTimer);
      activeRender?.abort();
      const controller = new AbortController();
      const validation = controlsPanel.syncValidation();
      const state = controlsPanel.getState();

      activeRender = controller;
      try {
        if (!validation.isValid) return;
        viewerContainer.classList.remove('is-ready');
        viewerContainer.setAttribute('aria-busy', 'true');
        syncActionState();
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        const renderingRuntime = await getRenderingRuntime();
        if (controller.signal.aborted) return;
        const result = await renderingRuntime.renderIntersectedLetterPairs(
          validation.normalizedWordLeft,
          validation.normalizedWordRight,
          toRenderSettings(state),
          controller.signal,
        );
        if (!result || controller.signal.aborted) return;

        controlsPanel.showGeometryWarnings(
          result.floaterPairs,
          result.descenderPairs,
          result.elevatedPairs,
        );

        lastBasename = getFileBasename(
          validation.normalizedWordLeft,
          validation.normalizedWordRight,
        );
        lastRenderedFingerprint = geometryFingerprint(state);

        if (!skipHashWrite) {
          history.pushState(null, '', `#${encodeState(state)}`);
        }
      } catch (error) {
        console.error('Could not generate the ambigram', error);
      } finally {
        if (activeRender === controller) {
          activeRender = undefined;
          viewerContainer.classList.add('is-ready');
          viewerContainer.setAttribute('aria-busy', 'false');
          syncActionState();
        }
      }
    };

    controlsPanel.onWordsChange(() => {
      activeRender?.abort();
      window.clearTimeout(typingTimer);
      if (syncActionState()) {
        typingTimer = window.setTimeout(() => void renderFromInputs(), 250);
      }
    });
    controlsPanel.onWordAngleInput(syncActionState);
    controlsPanel.onWordAngleChange(() => {
      void renderFromInputs();
    });
    controlsPanel.onLetterSpacingInput(syncActionState);
    controlsPanel.onLetterSpacingChange(() => {
      void renderFromInputs();
    });
    controlsPanel.onFontChange(() => void renderFromInputs());
    controlsPanel.onBaseSettingsInput(syncActionState);
    controlsPanel.onBaseSettingsChange(() => {
      void renderFromInputs();
    });
    controlsPanel.onCameraModeChange((cameraMode) => {
      void getRenderingRuntime().then((runtime) => {
        runtime.setCameraMode(cameraMode);
      });
    });
    controlsPanel.onMaterialModeChange((materialMode) => {
      void getRenderingRuntime().then((runtime) => {
        runtime.setMaterialMode(materialMode);
      });
    });
    controlsPanel.onDownload(() => {
      if (!lastBasename) {
        return;
      }

      const fileBasename = lastBasename;
      void getRenderingRuntime().then((runtime) => {
        runtime.downloadStl(fileBasename);
      });
    });
    controlsPanel.onShare(() => {
      void import('./ui/share-dialog').then(({ openShareDialog }) => {
        openShareDialog();
      });
    });

    window.addEventListener('popstate', () => {
      controlsPanel.applyState(decodeState(location.hash, defaultUrlState));
      void renderFromInputs(true);
    });

    controlsPanel.setActionButtonsDisabled(true);

    controlsPanel.onLogoClick(() => {
      // biome-ignore lint/style/noNonNullAssertion: random index is bounded by array length
      const pair = EASTER_EGG_PAIRS[Math.floor(Math.random() * EASTER_EGG_PAIRS.length)]!;
      controlsPanel.setWords(pair[0], pair[1]);
      void renderFromInputs();
    });

    await renderFromInputs(true);
  } catch (error) {
    console.error('Error during initialization:', error);
    if (error instanceof Error) {
      console.error('Stack trace:', error.stack);
    }
  }

  window.addEventListener('beforeunload', () => {
    disposeRenderingRuntime?.();
  });
}

main().catch((error) => console.error(error));
