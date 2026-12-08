import type { FontId } from './fonts/catalog.generated';
import type { CameraMode, MaterialMode } from './types';
import { normalizeWord } from './word-pairs';

export type AppState = {
  wordLeft: string;
  wordRight: string;
  wordAngle: number;
  /** Slider and URL values are in tenths of a scene unit. */
  letterSpacing: number;
  fontIdLeft: FontId;
  fontIdRight: FontId | '__same__';
  normalizeHeight: boolean;
  baseEnabled: boolean;
  /** Slider and URL values are in tenths of a scene unit. */
  baseHeight: number;
  cameraMode: CameraMode;
  materialMode: MaterialMode;
};

export type RenderSettings = Omit<
  AppState,
  'wordLeft' | 'wordRight' | 'fontIdRight' | 'letterSpacing' | 'baseHeight'
> & {
  fontIdRight: FontId;
  /** Scene units. */
  letterSpacing: number;
  /** Scene units. */
  baseHeight: number;
};

/** Resolves the linked font and converts both dimensions to scene units. */
export function toRenderSettings(state: AppState): RenderSettings {
  return {
    wordAngle: state.wordAngle,
    letterSpacing: state.letterSpacing / 10,
    fontIdLeft: state.fontIdLeft,
    fontIdRight: state.fontIdRight === '__same__' ? state.fontIdLeft : state.fontIdRight,
    normalizeHeight: state.normalizeHeight,
    baseEnabled: state.baseEnabled,
    baseHeight: state.baseHeight / 10,
    cameraMode: state.cameraMode,
    materialMode: state.materialMode,
  };
}

export function geometryFingerprint(state: AppState): string {
  const { wordAngle, letterSpacing, fontIdLeft, fontIdRight, baseEnabled, baseHeight } =
    toRenderSettings(state);
  return JSON.stringify([
    state.normalizeHeight,
    normalizeWord(state.wordLeft),
    normalizeWord(state.wordRight),
    wordAngle,
    letterSpacing,
    fontIdLeft,
    fontIdRight,
    baseEnabled,
    baseHeight,
  ]);
}
