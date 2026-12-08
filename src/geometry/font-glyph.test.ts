import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { beforeAll, expect, it } from 'vitest';
import mondaData from '../assets/fonts/monda.typeface.json?raw';
import { createIntersectedGlyphSolidFromFont } from './font-glyph';
import { initManifold } from './manifold';

const font = new FontLoader().parse(JSON.parse(mondaData));
const grounded = { hasDescender: false, isElevated: false };

beforeAll(initManifold);

it.each([
  {
    left: '-',
    right: 'A',
    leftBaseline: { hasDescender: false, isElevated: true },
    rightBaseline: grounded,
  },
  {
    left: 'A',
    right: '_',
    leftBaseline: grounded,
    rightBaseline: { hasDescender: true, isElevated: false },
  },
])('uses matched baselines for $left/$right', ({ left, right, leftBaseline, rightBaseline }) => {
  const original = createIntersectedGlyphSolidFromFont(font, font, left, right, 90, false);
  using _originalSolid = original.solid;
  expect(original.leftBaseline).toEqual(leftBaseline);
  expect(original.rightBaseline).toEqual(rightBaseline);

  const matched = createIntersectedGlyphSolidFromFont(font, font, left, right, 90, true);
  using _matchedSolid = matched.solid;
  expect(matched.leftBaseline).toEqual(grounded);
  expect(matched.rightBaseline).toEqual(grounded);
});
