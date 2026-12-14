// Eenvoudige testvormen (Steven 14 dec): met één klik laden, zonder STEP-bestand. Basis op z = 0, midden op de oorsprong.
import { makeBaseBox, makeCylinder, drawRoundedRectangle, draw } from 'replicad';

const rond = (s, r = 5) => { try { return s.fillet(r); } catch { return s; } };
export const TESTVORMEN = [
  { id: 'kubus', label: 'Kubus 100', make: () => rond(makeBaseBox(100, 100, 70)) },
  { id: 'balk', label: 'Balk 200×80', make: () => rond(makeBaseBox(200, 80, 60)) },
  { id: 'cilinder', label: 'Cilinder Ø100', make: () => rond(makeCylinder(50, 80, [0, 0, 0])) },
  { id: 'stadion', label: 'Stadion 160×80', make: () => rond(drawRoundedRectangle(160, 80, 39.9).sketchOnPlane('XY').extrude(60)) },
  {
    id: 'beker', label: 'Beker (conisch)',
    make: () => {
      const s = draw([0, 0]).hLineTo(40).lineTo([55, 90]).hLineTo(0).close().sketchOnPlane('XZ').revolve([0, 0, 1]);
      try { return s.fillet(5, (e) => e.ofCurveType('CIRCLE')); } catch { return s; }
    },
  },
];
export function testvorm(id) {
  const t = TESTVORMEN.find((q) => q.id === id);
  const shape = t.make();
  return new File([shape.blobSTEP()], `test-${t.id}.step`, { type: 'application/step' });
}
