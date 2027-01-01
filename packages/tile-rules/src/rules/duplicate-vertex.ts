/**
 * Rule: `tile/duplicate-vertex`
 *
 * Detects duplicate consecutive vertices in line and polygon geometries.
 *
 * @remarks
 * A duplicate vertex occurs when two or more positions in a ring share
 * identical integer-grid coordinates — a common artefact of aggressive
 * floating-point quantization during tile compilation. The collapsed
 * segment has zero length and contributes no area or direction, which can:
 *
 * - Confuse downstream geometry processors that assume distinct vertices
 * - Inflate vertex counts without adding geometric information
 * - Trigger false positives in other validators (e.g. winding-order checks
 *   that compute cross-products over zero-length edges)
 *
 * The mandatory start-equals-end closing pair of closed rings is excluded
 * and never reported — it is a structural requirement of the MVT format,
 * not a defect.
 *
 * Applies to Point, LineString, and Polygon features.
 *
 * @see {@link zeroAreaRingRule} — catches rings where the entire area collapses
 * @see {@link degenerateGeometryRule} — catches rings with too few vertices
 */
import type { Rule } from '@tileguard/core';
import { findDuplicateVertices } from '../geometry.js';
import { getVectorTile, VECTOR_TILE_ARTIFACT_TYPE } from '../types.js';

export const duplicateVertexRule: Rule = {
  id: 'tile/duplicate-vertex',
  meta: {
    description:
      'Geometry rings must not contain duplicate consecutive vertices caused by coordinate quantization.',
    defaultSeverity: 'warning',
    docsUrl: 'https://tileguard.dev/rules/tile/duplicate-vertex',
    recommended: true,
    since: '0.7.1',
  },
  artifactTypes: [VECTOR_TILE_ARTIFACT_TYPE],

  create(context) {
    const tile = getVectorTile(context.artifact);

    for (const [layerName, layer] of Object.entries(tile.layers)) {
      for (
        let featureIndex = 0;
        featureIndex < layer.features.length;
        featureIndex += 1
      ) {
        const feature = layer.features[featureIndex]!;
        for (const issue of findDuplicateVertices(feature)) {
          context.report({
            message: `Layer "${layerName}", feature ${featureIndex}, ring ${issue.partIndex} has a duplicate vertex at index ${issue.pointIndex}.`,
            location: {
              layer: layerName,
              featureIndex,
              ...(issue.partIndex !== undefined && {
                partIndex: issue.partIndex,
              }),
            },
            suggestion:
              'Remove the duplicate vertex or re-export the tile with a higher coordinate precision.',
            data: {
              layer: layerName,
              featureIndex,
              partIndex: issue.partIndex,
              pointIndex: issue.pointIndex,
            },
          });
        }
      }
    }
  },
};
