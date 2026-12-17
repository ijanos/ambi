import type {
  Manifold as ManifoldSolid,
  ManifoldToplevel,
  SimplePolygon,
  Vec2,
  Vec3,
} from 'manifold-3d';
import type { Font } from 'three/addons/loaders/FontLoader.js';
import { getManifold } from './manifold';

const GLYPH_SIZE = 10;
const GLYPH_DEPTH = 5 * GLYPH_SIZE;
const CURVE_SEGMENTS = 12;
const EPSILON = 1e-6;

type OutlinePoint = {
  x: number;
  y: number;
};

type ShapePoints = {
  shape: OutlinePoint[];
  holes: OutlinePoint[][];
};

type ExtractableShape = {
  extractPoints(curveSegments: number): ShapePoints;
};

function arePointsEqual(a: Vec2, b: Vec2): boolean {
  return Math.abs(a[0] - b[0]) < EPSILON && Math.abs(a[1] - b[1]) < EPSILON;
}

function toVec2(point: OutlinePoint): Vec2 {
  return [point.x, point.y];
}

function removeClosingPoint(contour: Vec2[]) {
  if (contour.length < 2) {
    return;
  }

  // biome-ignore lint/style/noNonNullAssertion: guarded by length >= 2 check above
  const first = contour[0]!;
  // biome-ignore lint/style/noNonNullAssertion: guarded by length >= 2 check above
  const last = contour[contour.length - 1]!;
  if (arePointsEqual(first, last)) {
    contour.pop();
  }
}

function sanitizeContour(points: OutlinePoint[]): SimplePolygon {
  const contour: Vec2[] = [];

  for (const point of points) {
    const next = toVec2(point);
    const previous = contour.at(-1);

    if (previous && arePointsEqual(previous, next)) {
      continue;
    }

    contour.push(next);
  }

  removeClosingPoint(contour);

  if (contour.length < 3) {
    throw new Error(`Invalid contour: expected at least 3 unique points, got ${contour.length}`);
  }

  return contour;
}

function shapeToContours(shape: ExtractableShape): SimplePolygon[] {
  const { shape: outerPoints, holes } = shape.extractPoints(CURVE_SEGMENTS);
  const contours: SimplePolygon[] = [sanitizeContour(outerPoints)];

  for (const holePoints of holes) {
    contours.push(sanitizeContour(holePoints));
  }

  return contours;
}

function collectContours(shapes: ExtractableShape[]): SimplePolygon[] {
  const contours: SimplePolygon[] = [];

  for (const shape of shapes) {
    contours.push(...shapeToContours(shape));
  }

  return contours;
}

export type BaselineStatus = {
  hasDescender: boolean;
  isElevated: boolean;
};

function checkBaseline(glyph: ManifoldSolid): BaselineStatus {
  const DESCENDER_EPSILON = 0.19;
  const minY = glyph.boundingBox().min[1];
  if (!Number.isFinite(minY)) return { hasDescender: false, isElevated: false };

  const hasDescender = minY < -DESCENDER_EPSILON;
  const isElevated = minY > EPSILON;

  return { hasDescender, isElevated };
}

function getBoxCenter(solid: ManifoldSolid): Vec3 {
  const box = solid.boundingBox();
  return [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  ];
}

function centerSolid(solid: ManifoldSolid): ManifoldSolid {
  // Center the solid along the x and z axes, keeping y at 0 to keep letters base aligned
  const [x, , z] = getBoxCenter(solid);
  return solid.translate(-x, 0, -z);
}

function extrudeContours(manifold: ManifoldToplevel, contours: SimplePolygon[]): ManifoldSolid {
  using crossSection = manifold.CrossSection.nonZero(contours);
  using solid = crossSection.extrude(GLYPH_DEPTH, 0, 0, [1, 1], true);
  return centerSolid(solid);
}

export type GlyphIntersectionResult = {
  solid: ManifoldSolid;
  hasFloaters: boolean;
  leftBaseline: BaselineStatus;
  rightBaseline: BaselineStatus;
};

function isWhitespace(character: string): boolean {
  return character.trim().length === 0;
}

function createGlyphSolidFromFont(font: Font, character: string): ManifoldSolid {
  const manifold = getManifold();
  const shapes = font.generateShapes(character, GLYPH_SIZE);

  if (shapes.length === 0) {
    // Space and other whitespace characters are valid glyphs with no outlines.
    // Return an empty solid that acts as a no-op spacer: when intersected with
    // any real glyph it produces nothing, leaving a gap in the output.
    if (isWhitespace(character)) {
      using cube = manifold.Manifold.cube([1, 1, 1]);
      return cube.subtract(cube);
    }
    throw new Error(`No glyph shapes generated for character ${JSON.stringify(character)}`);
  }

  return extrudeContours(manifold, collectContours(shapes));
}

function matchGlyphHeight(glyph: ManifoldSolid, target: ManifoldSolid): ManifoldSolid | null {
  const box = glyph.boundingBox();
  const targetBox = target.boundingBox();
  const height = box.max[1] - box.min[1];
  const targetHeight = targetBox.max[1] - targetBox.min[1];
  if (height <= EPSILON || targetHeight < height) return null;
  const scale = targetHeight / height;
  using scaled = glyph.scale([scale, scale, 1]);
  return scaled.translate(0, targetBox.min[1] - box.min[1] * scale, 0);
}

export function createIntersectedGlyphSolidFromFont(
  fontLeft: Font,
  fontRight: Font,
  firstCharacter: string,
  secondCharacter: string,
  rotatedGlyphYDegrees: number,
  normalizeHeight: boolean,
): GlyphIntersectionResult {
  using firstGlyph = createGlyphSolidFromFont(fontLeft, firstCharacter);
  using secondGlyph = createGlyphSolidFromFont(fontRight, secondCharacter);
  using matchedFirst = normalizeHeight ? matchGlyphHeight(firstGlyph, secondGlyph) : null;
  using matchedSecond =
    normalizeHeight && !matchedFirst ? matchGlyphHeight(secondGlyph, firstGlyph) : null;
  const leftGlyph = matchedFirst ?? firstGlyph;
  const rightGlyph = matchedSecond ?? secondGlyph;
  const leftBaseline = checkBaseline(leftGlyph);
  const rightBaseline = checkBaseline(rightGlyph);
  using rotatedSecondGlyph = rightGlyph.rotate(0, rotatedGlyphYDegrees, 0);
  const intersection = leftGlyph.intersect(rotatedSecondGlyph);

  try {
    const components = intersection.decompose();
    let hasFloaters = false;
    try {
      if (components.length > 1) {
        // Convert Manifold's relative precision to a distance from the baseline.
        const { min, max } = intersection.boundingBox();
        const scale = Math.max(...max, ...min.map(Math.abs));
        const tolerance = Math.max(EPSILON, scale * intersection.getPrecision());
        hasFloaters = components.some((component) => component.boundingBox().min[1] > tolerance);
      }
    } finally {
      for (const component of components) {
        component.delete();
      }
    }

    return { solid: intersection, hasFloaters, leftBaseline, rightBaseline };
  } catch (error) {
    intersection.delete();
    throw error;
  }
}
