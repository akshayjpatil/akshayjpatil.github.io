/** Lays the meshes of everyone in the cast. It takes about a second and needs no page, so a worker can do it. */
import { shapesOf } from './cast-sculpt';
import { foePieces } from './foes-bodies';
import { soldierPieces } from './soldier-body';

/** The numbers make the meshes coarser than they were sculpted. Nobody sees the difference from 3 metres. */
export const sculptCast = () => ({
  soldier: shapesOf(soldierPieces(), 1.3),
  bramble: shapesOf(foePieces.bramble(), 1.35),
  lantern: shapesOf(foePieces.lantern(), 1.2),
  cairn: shapesOf(foePieces.cairn(), 1),
  warden: shapesOf(foePieces.warden(), 1),
});

export type CastShapes = ReturnType<typeof sculptCast>;
