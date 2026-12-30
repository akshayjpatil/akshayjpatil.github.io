/** Draws the leaves that come loose from the trees: small, folded and tumbling. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Quaternion,
  Vector3,
  type Node,
} from 'three/webgpu';
import { attribute, cross, normalGeometry, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl';
import type { Air } from './air';
import type { Land } from './land';
import { createLitter, MOST_LEAVES, type Passer } from './litter';
import type { Painter } from './paint';

const Y = new Vector3(0, 1, 0);

/** One leaf of length 2: pointed, folded along its rib and curled at the tip. */
function leafShape() {
  const rows = [[-1, 0], [-0.45, 0.42], [0.15, 0.5], [0.65, 0.3], [1, 0]] as const;
  const points: number[] = [];
  const at = (row: number, side: number): number[] => {
    const [along, wide] = rows[row];
    return [side * wide, Math.abs(side) * wide * 0.34 - along * along * 0.16, along];
  };
  for (let row = 1; row < rows.length; row++) {
    for (const side of [-1, 1]) {
      points.push(...at(row - 1, 0), ...at(row - 1, side), ...at(row, 0), ...at(row, 0), ...at(row - 1, side), ...at(row, side));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.computeVertexNormals();
  // Both halves face up, whichever way round their corners go.
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) {
    if (normal.getY(i) < 0) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  }
  return geometry;
}

export function createDrift(land: Land, air: Air, paint: Painter) {
  const litter = createLitter(land, (x, z, seconds) => air.breezeAt(x, z, seconds));
  const shape = leafShape();
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', shape.getAttribute('position'));
  geometry.setAttribute('normal', shape.getAttribute('normal'));
  const buffers = { spot: 4, turn: 4, tint: 3 } as const;
  for (const [name, size] of Object.entries(buffers)) {
    const values = new InstancedBufferAttribute(new Float32Array(MOST_LEAVES * size), size);
    geometry.setAttribute(name, values.setUsage(DynamicDrawUsage));
  }
  geometry.instanceCount = 0;

  const spot = attribute<'vec4'>('spot', 'vec4');
  const turn = attribute<'vec4'>('turn', 'vec4');
  const turned = (v: Node<'vec3'>) => v.add(cross(turn.xyz, cross(turn.xyz, v).add(v.mul(turn.w))).mul(2));
  const rib = varying(positionGeometry.x);
  const material = paint({
    colour: varying(attribute<'vec3'>('tint', 'vec3')),
    detail: vec3(smoothstep(0.07, 0.02, rib.abs()).mul(0.35).add(0.92)),
    position: turned(positionGeometry).mul(spot.w).add(spot.xyz),
    normal: varying(turned(normalGeometry)),
    side: DoubleSide,
    through: 0.6,
    rim: 0,
    soft: 0.3,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;

  const colour = new Color();
  const [up, aside] = [new Vector3(), new Vector3()];
  const [rest, spin, tip] = [new Quaternion(), new Quaternion(), new Quaternion()];
  return {
    mesh,
    update(dt: number, passer: Passer) {
      litter.update(dt, air.clock.value, passer);
      const [spots, turns, tints] = ['spot', 'turn', 'tint'].map((name) => geometry.getAttribute(name));
      litter.leaves.forEach((leaf, i) => {
        const { x, y, z, yaw, tilt, lain } = leaf;
        spots.setXYZW(i, x, y + 0.015, z, litter.sizeOf(leaf));
        // One that lies there lies along the ground.
        rest.identity();
        if (lain >= 0 && y > 0.05) {
          const reach = 0.4;
          up.set(land.heightAt(x - reach, z) - land.heightAt(x + reach, z), reach * 2, land.heightAt(x, z - reach) - land.heightAt(x, z + reach));
          rest.setFromUnitVectors(Y, up.normalize());
        }
        spin.setFromAxisAngle(Y, yaw);
        tip.setFromAxisAngle(aside.set(0, 0, 1), tilt);
        rest.multiply(spin).multiply(tip);
        turns.setXYZW(i, rest.x, rest.y, rest.z, rest.w);
        colour.setHex(leaf.colour);
        tints.setXYZ(i, colour.r, colour.g, colour.b);
      });
      geometry.instanceCount = litter.leaves.length;
      mesh.visible = litter.leaves.length > 0;
      for (const buffer of [spots, turns, tints]) buffer.needsUpdate = true;
    },
  };
}
