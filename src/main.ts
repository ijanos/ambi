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
import { setupEditorSheet } from './ui/editor-sheet';
import { decodeState, encodeState } from './url-state';
import { WebGLRendererError } from './viewer/renderer-error';

const DEFAULT_WORD_LEFT = 'HELLO';
const DEFAULT_WORD_RIGHT = 'WORLD';

function showInitializationError(container: HTMLElement, error: unknown): void {
  console.error('Error during initialization:', error);
  const loader = container.querySelector('#viewer-loader');
  if (!loader) return;

  const webGlUnavailable = error instanceof WebGLRendererError;
  const message = document.createElement('p');
  message.textContent = webGlUnavailable
    ? 'JavaScript is enabled, but WebGL is not available. WebGL is required for this application.'
    : 'The 3D viewer could not start. Please reload the page to try again.';
  loader.setAttribute('role', 'alert');
  loader.setAttribute(
    'aria-label',
    webGlUnavailable ? 'WebGL unavailable' : 'Viewer initialization failed',
  );
  loader.replaceChildren(message);

  container.classList.remove('is-ready');
  container.setAttribute('aria-busy', 'false');
}

async function main() {
  let renderingRuntime: RenderingRuntime | undefined;
  const viewerContainer = document.getElementById('viewer');

  try {
    if (!viewerContainer) {
      throw new Error('Viewer container not found');
    }

    const handle = document.querySelector<HTMLButtonElement>('#sheet-handle');
    const app = document.getElementById('app');
    if (handle && app) setupEditorSheet(handle, app);

    const controlsPanel = new ControlsPanel({
      defaultWordLeft: DEFAULT_WORD_LEFT,
      defaultWordRight: DEFAULT_WORD_RIGHT,
      defaultFontId: DEFAULT_FONT_ID,
      fontOptions: FONT_OPTIONS,
    });

    const defaultUrlState = controlsPanel.getState();
    controlsPanel.applyState(decodeState(location.hash, defaultUrlState));

    let renderingRuntimePromise: Promise<RenderingRuntime | undefined> | undefined;

    let lastBasename: string | undefined;
    let lastRenderedFingerprint: string | undefined;

    const getRenderingRuntime = () => {
      if (!renderingRuntimePromise) {
        renderingRuntimePromise = import('./rendering/runtime')
          .then(async ({ createRenderingRuntime }) => {
            const runtime = await createRenderingRuntime(viewerContainer);
            renderingRuntime = runtime;
            return runtime;
          })
          .catch((error) => {
            showInitializationError(viewerContainer, error);
            return undefined;
          });
      }

      return renderingRuntimePromise;
    };

    const getFileBasename = (left: string, right: string): string =>
      `${left}_${right}`.replace(/[^\p{L}\p{N}_-]+/gu, '_');

    let activeRender: AbortController | undefined;
    let typingTimer: number | undefined;

    const readInputs = () => {
      const validation = controlsPanel.syncValidation();
      const state = controlsPanel.getState();
      return { validation, state, fingerprint: geometryFingerprint(state) };
    };

    const syncActionState = ({ validation, fingerprint }: ReturnType<typeof readInputs>) => {
      const needsRender = fingerprint !== lastRenderedFingerprint;
      controlsPanel.setActionButtonsDisabled(
        !validation.isValid || needsRender || !!activeRender,
        !!activeRender,
      );
      return validation.isValid && needsRender;
    };

    const renderFromInputs = async (skipHashWrite = false) => {
      window.clearTimeout(typingTimer);
      activeRender?.abort();
      const controller = new AbortController();
      const inputs = readInputs();
      const { validation, state, fingerprint } = inputs;

      activeRender = controller;
      try {
        if (!validation.isValid) return;
        viewerContainer.classList.remove('is-ready');
        viewerContainer.setAttribute('aria-busy', 'true');
        syncActionState(inputs);
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        const runtime = await getRenderingRuntime();
        if (!runtime || controller.signal.aborted) return;
        const result = await runtime.renderIntersectedLetterPairs(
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
        lastRenderedFingerprint = fingerprint;

        if (!skipHashWrite) {
          history.pushState(null, '', `#${encodeState(state)}`);
        }
      } catch (error) {
        console.error('Could not generate the ambigram', error);
      } finally {
        if (activeRender === controller) {
          activeRender = undefined;
          viewerContainer.classList.toggle('is-ready', !!renderingRuntime);
          viewerContainer.setAttribute('aria-busy', 'false');
          syncActionState(validation.isValid ? readInputs() : inputs);
        }
      }
    };

    const scheduleRender = () => {
      activeRender?.abort();
      window.clearTimeout(typingTimer);
      if (syncActionState(readInputs())) {
        typingTimer = window.setTimeout(() => void renderFromInputs(), 250);
      }
    };

    controlsPanel.onWordsChange(scheduleRender);
    controlsPanel.onGeometryInput(() => syncActionState(readInputs()));
    controlsPanel.onGeometryChange(() => void renderFromInputs());
    controlsPanel.onCameraModeChange((cameraMode) => {
      void getRenderingRuntime().then((runtime) => {
        runtime?.setCameraMode(cameraMode);
      });
    });
    controlsPanel.onMaterialModeChange((materialMode) => {
      void getRenderingRuntime().then((runtime) => {
        runtime?.setMaterialMode(materialMode);
      });
    });
    controlsPanel.onDownload(() => {
      if (!lastBasename) {
        return;
      }

      const fileBasename = lastBasename;
      void getRenderingRuntime().then((runtime) => {
        runtime?.downloadStl(fileBasename);
      });
    });
    controlsPanel.onShare(() => {
      const url = new URL(location.href);
      url.hash = encodeState(controlsPanel.getState());
      void import('./ui/share-dialog').then(({ openShareDialog }) => {
        openShareDialog(url.href);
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
    if (viewerContainer) showInitializationError(viewerContainer, error);
    else console.error(error);
  }

  window.addEventListener('pagehide', (event) => {
    // A page in the back-forward cache resumes with this same renderer and controls.
    if (event.persisted) return;
    renderingRuntime?.dispose();
  });
}

main().catch((error) => console.error(error));
