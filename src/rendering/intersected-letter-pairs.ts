import type { BufferGeometry } from 'three';
import type { Font } from 'three/addons/loaders/FontLoader.js';
import { createIntersectedGlyphSolidFromFont } from '../geometry/font-glyph';
import { manifoldToThree } from '../viewer/mesh-bridge';
import { createLetterPairs } from '../word-pairs';

export type BuildResult = {
  geometries: BufferGeometry[];
  rotationY: number;
  /** Character pairs (e.g. "L/R") where floating intersection geometry was detected. */
  floaterPairs: string[];
  /** Character pairs where one or both glyph outlines extend below the baseline. */
  descenderPairs: string[];
  /** Character pairs where one or both glyph outlines are entirely above the baseline. */
  elevatedPairs: string[];
};

export function buildIntersectedLetterPairGeometries(
  fontLeft: Font,
  fontRight: Font,
  wordLeft: string,
  wordRight: string,
  wordAngle: number,
  normalizeHeight: boolean,
): BuildResult {
  const rotationY = (-wordAngle * Math.PI) / 360;
  const letterPairs = createLetterPairs(wordLeft, wordRight);

  const floaterPairs: string[] = [];
  const descenderPairs: string[] = [];
  const elevatedPairs: string[] = [];
  const geometries = letterPairs.map(({ leftCharacter, rightCharacter }) => {
    const {
      solid: intersection,
      hasFloaters,
      leftBaseline,
      rightBaseline,
    } = createIntersectedGlyphSolidFromFont(
      fontLeft,
      fontRight,
      leftCharacter,
      rightCharacter,
      wordAngle,
      normalizeHeight,
    );

    // using takes ownership of the solid for automatic disposal
    using _solid = intersection;

    if (hasFloaters) {
      floaterPairs.push(`${leftCharacter}/${rightCharacter}`);
    }
    if (leftBaseline.hasDescender || rightBaseline.hasDescender) {
      descenderPairs.push(`${leftCharacter}/${rightCharacter}`);
    }
    if (leftBaseline.isElevated || rightBaseline.isElevated) {
      elevatedPairs.push(`${leftCharacter}/${rightCharacter}`);
    }

    return manifoldToThree(intersection.getMesh());
  });

  return { geometries, rotationY, floaterPairs, descenderPairs, elevatedPairs };
}
