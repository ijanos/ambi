import type {
  FillRule,
  Manifold as ManifoldSolid,
  ManifoldToplevel,
  Mesh,
  SimplePolygon,
  Vec2,
  Vec3,
} from 'manifold-3d';
import type { Font } from 'three/addons/loaders/FontLoader.js';
import { getManifold } from './manifold';

const GLYPH_SIZE = 10;
const GLYPH_DEPTH = 5 * GLYPH_SIZE;
const CURVE_SEGMENTS = 12;
const FILL_RULE: FillRule = 'NonZero';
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

function logOutlineStats(character: string, contours: SimplePolygon[]) {
  console.log('[font-glyph] outline stats', {
    character,
    curveSegments: CURVE_SEGMENTS,
    contourCount: contours.length,
    pointsPerContour: contours.map((contour) => contour.length),
  });
}

export type BaselineStatus = {
  hasDescender: boolean;
  isElevated: boolean;
};

function checkBaseline(character: string, glyph: ManifoldSolid): BaselineStatus {
  const DESCENDER_EPSILON = 0.19;
  const minY = glyph.boundingBox().min[1];
  if (!Number.isFinite(minY)) return { hasDescender: false, isElevated: false };

  const hasDescender = minY < -DESCENDER_EPSILON;
  const isElevated = minY > EPSILON;

  if (hasDescender) {
    console.warn('[font-glyph] Glyph extends below baseline', {
      character,
      minY: minY.toFixed(3),
    });
  } else if (isElevated) {
    console.warn('[font-glyph] Glyph floats above baseline', {
      character,
      minY: minY.toFixed(3),
    });
  }

  return { hasDescender, isElevated };
}

function logMeshStats(character: string, manifoldMesh: Mesh) {
  console.log('[font-glyph] mesh stats', {
    character,
    numProp: manifoldMesh.numProp,
    vertProperties: manifoldMesh.vertProperties.length,
    vertices: manifoldMesh.vertProperties.length / manifoldMesh.numProp,
    triangles: manifoldMesh.triVerts.length / 3,
  });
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

function extrudeContours(
  manifold: ManifoldToplevel,
  character: string,
  contours: SimplePolygon[],
): ManifoldSolid {
  using crossSection = manifold.CrossSection.ofPolygons(contours, FILL_RULE);
  using solid = crossSection.extrude(GLYPH_DEPTH, 0, 0, [1, 1], true);
  const centeredSolid = centerSolid(solid);

  logMeshStats(character, centeredSolid.getMesh());
  return centeredSolid;
}

export type GlyphIntersectionResult = {
  solid: ManifoldSolid;
  /** Number of components that are elevated above the baseplate (Y=0). */
  floaterCount: number;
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

  const contours = collectContours(shapes);
  logOutlineStats(character, contours);

  return extrudeContours(manifold, character, contours);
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
  const leftBaseline = checkBaseline(firstCharacter, leftGlyph);
  const rightBaseline = checkBaseline(secondCharacter, rightGlyph);
  using rotatedSecondGlyph = rightGlyph.rotate(0, rotatedGlyphYDegrees, 0);
  const intersection = leftGlyph.intersect(rotatedSecondGlyph);

  // Detect disconnected components in the intersection result.
  // decompose() splits the solid into topologically disconnected pieces.
  // A component is only a problem for 3D printing if it's elevated above
  // the baseplate (Y=0); components touching Y≈0 can be printed fine.
  const components = intersection.decompose();
  let floaterCount = 0;
  try {
    if (components.length > 1) {
      const baseplateTolerance = Math.max(EPSILON, intersection.tolerance());
      const componentInfo = components.map((comp, i) => {
        const box = comp.boundingBox();
        return {
          index: i,
          volume: comp.volume(),
          minY: box.min[1],
          onBaseplate: box.min[1] <= baseplateTolerance,
        };
      });

      // Sort by volume descending so the largest component is first
      componentInfo.sort((a, b) => b.volume - a.volume);

      const baseplateComponents = componentInfo.filter((c) => c.onBaseplate);
      const floatingComponents = componentInfo.filter((c) => !c.onBaseplate);
      floaterCount = floatingComponents.length;

      if (floatingComponents.length > 0) {
        console.warn('[font-glyph] Truly floating geometry in intersection', {
          characters: `${firstCharacter}/${secondCharacter}`,
          totalComponents: components.length,
          baseplateComponents: baseplateComponents.length,
          floatingComponents: floatingComponents.length,
          floatingVolumes: floatingComponents.map((c) => c.volume.toFixed(2)),
          floatingMinY: floatingComponents.map((c) => c.minY.toFixed(3)),
        });
      } else {
        console.info('[font-glyph] Disconnected components all touch baseplate (printable)', {
          characters: `${firstCharacter}/${secondCharacter}`,
          componentCount: components.length,
          volumes: componentInfo.map((c) => c.volume.toFixed(2)),
        });
      }
    }
  } finally {
    // Dispose decomposed components; they are copies, not the original intersection.
    for (const comp of components) {
      comp.delete();
    }
  }

  logMeshStats(`${firstCharacter}/${secondCharacter} intersection`, intersection.getMesh());

  return {
    solid: intersection,
    floaterCount,
    leftBaseline,
    rightBaseline,
  };
}
