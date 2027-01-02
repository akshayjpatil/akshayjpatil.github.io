/** Everyone on the island: the soldier and the creatures. */
import { Group, type Vector3 } from 'three/webgpu';
import type { Game } from '../lib/isle';
import type { Air } from './air';
import type { CastShapes } from './cast-shapes';
import { createFoes } from './foes';
import type { Painter } from './paint';
import { createSoldier, type Standing } from './soldier';

export function createCast(air: Air, paint: Painter, shapes: CastShapes, heightAt: (x: number, z: number) => number) {
  const soldier = createSoldier(shapes.soldier, air, paint, heightAt);
  const foes = createFoes(shapes, air, paint);
  const group = new Group();
  group.add(soldier.group, foes.group);
  let spot: Standing = { x: 0, y: 0, z: 0, yaw: 0 };

  return {
    group,
    /** Where the soldier stands while there is no game. */
    pose(at: Standing) {
      spot = at;
    },
    update(game: Game | null, dt: number) {
      if (game) {
        const { target } = game.soldier;
        const aimedAt = target === null ? undefined : game.foes.find(({ id }) => id === target);
        soldier.update(game.soldier, aimedAt ?? null, game.over && !game.won, game.won, dt);
      } else soldier.stand(spot, dt);
      foes.update(game, dt);
    },
    /** The end of the rifle's barrel, after the last `update`. */
    muzzle: (into: Vector3) => soldier.muzzle(into),
  };
}
