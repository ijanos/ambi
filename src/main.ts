// Polyfill Symbol.dispose at the absolute entry point for all browser environments (like Safari)
if (typeof Symbol !== 'undefined' && !Symbol.dispose) {
  Object.defineProperty(Symbol, 'dispose', {
    value: Symbol.for('Symbol.dispose'),
    configurable: false,
    enumerable: false,
    writable: false,
  });
}

import { type AppState, geometryFingerprint, toRenderSettings } from './app-state';
import { DEFAULT_FONT_ID, FONT_OPTIONS } from './fonts/catalog.generated';
import type { RenderingRuntime, RenderOptions } from './rendering/runtime';
import { ControlsPanel } from './ui/controls-panel';
import { decodeState, encodeState } from './url-state';

const DEFAULT_WORD_LEFT = 'HELLO';
const DEFAULT_WORD_RIGHT = 'WORLD';

const EASTER_EGG_PAIRS: readonly [string, string][] = [
  ['AMBI', 'GRAM'],
  ['BAKE', 'CAKE'],
  ['BEEP', 'BOOP'],
  ['BLACK', 'WHITE'],
  ['BOAT', 'COAT'],
  ['CAT', 'BAT'],
  ['CHAOS', 'ORDER'],
  ['DUSK', 'DAWN'],
  ['EAST', 'WEST'],
  ['FAST', 'SLOW'],
  ['FLIP', 'FLOP'],
  ['HISTORY', 'MYSTERY'],
  ['HOCUS', 'POCUS'],
  ['LISTEN', 'SILENT'],
  ['LOVE', 'HATE'],
  ['MARIO', 'LUIGI'],
  ['MORE', 'LESS'],
  ['PING', 'PONG'],
  ['PUSH', 'PULL'],
  ['ROCK', 'STAR'],
  ['SING', 'SONG'],
  ['TIK', 'TOK'],
  ['WIBBLY', 'WOBBLY'],
  ['WORK', 'PLAY'],
  ['YING', 'YANG'],
];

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

    let appIsUpdatingHash = false;
    const pushUrlState = (state: AppState) => {
      appIsUpdatingHash = true;
      try {
        history.pushState(null, '', `#${encodeState(state)}`);
      } finally {
        appIsUpdatingHash = false;
      }
    };

    const defaultUrlState = controlsPanel.getState();
    controlsPanel.applyState(decodeState(location.hash, defaultUrlState));

    let renderingRuntimePromise: Promise<RenderingRuntime> | undefined;

    let lastBasename: string | undefined;
    let lastRenderedState: AppState | undefined;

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

    const syncDownloadDirtyState = () => {
      const validation = controlsPanel.syncValidation();
      if (!validation.isValid || !lastRenderedState) {
        controlsPanel.setActionButtonsDisabled(true);
        return;
      }

      const isDirty =
        geometryFingerprint(controlsPanel.getState()) !== geometryFingerprint(lastRenderedState);

      controlsPanel.setActionButtonsDisabled(isDirty);
    };

    const renderFromInputs = async (opts: { skipHashWrite?: boolean } = {}) => {
      const validation = controlsPanel.syncValidation();
      if (!validation.isValid) {
        controlsPanel.setActionButtonsDisabled(true);
        return;
      }

      const state = controlsPanel.getState();
      const renderOptions: RenderOptions = {
        ...toRenderSettings(state),
        sceneMeshYRotationRadians: (-state.wordAngle * Math.PI) / 360,
      };

      viewerContainer.classList.remove('is-ready');
      viewerContainer.setAttribute('aria-busy', 'true');

      // Yield control to the browser paint cycle to ensure the spinner is visible and animating before heavy synchronous operations block the thread.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

      try {
        const renderingRuntime = await getRenderingRuntime();
        const result = await renderingRuntime.renderIntersectedLetterPairs(
          validation.normalizedWordLeft,
          validation.normalizedWordRight,
          renderOptions,
        );

        controlsPanel.showGeometryWarnings(
          result.floaterPairs,
          result.descenderPairs,
          result.elevatedPairs,
        );

        lastBasename = getFileBasename(
          validation.normalizedWordLeft,
          validation.normalizedWordRight,
        );
        lastRenderedState = state;

        syncDownloadDirtyState();
        if (!opts.skipHashWrite) {
          pushUrlState(state);
        }
      } finally {
        viewerContainer.classList.add('is-ready');
        viewerContainer.setAttribute('aria-busy', 'false');
      }
    };

    controlsPanel.onWordsChange(syncDownloadDirtyState);
    controlsPanel.onWordAngleInput(syncDownloadDirtyState);
    controlsPanel.onWordAngleChange(() => {
      void renderFromInputs();
    });
    controlsPanel.onLetterSpacingInput(syncDownloadDirtyState);
    controlsPanel.onLetterSpacingChange(() => {
      void renderFromInputs();
    });
    controlsPanel.onFontChange(syncDownloadDirtyState);
    controlsPanel.onBaseSettingsInput(syncDownloadDirtyState);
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
    controlsPanel.onSubmit(() => {
      void renderFromInputs();
    });

    window.addEventListener('popstate', () => {
      if (appIsUpdatingHash) return;
      controlsPanel.applyState(decodeState(location.hash, defaultUrlState));
      void renderFromInputs({ skipHashWrite: true });
    });

    controlsPanel.setActionButtonsDisabled(true);

    controlsPanel.onLogoClick(() => {
      // biome-ignore lint/style/noNonNullAssertion: random index is bounded by array length
      const pair = EASTER_EGG_PAIRS[Math.floor(Math.random() * EASTER_EGG_PAIRS.length)]!;
      controlsPanel.setWordsAndSubmit(pair[0], pair[1]);
    });

    await renderFromInputs({ skipHashWrite: true });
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
