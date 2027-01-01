// Vaste vormen (R5) voor de controles in Node; de app zelf gebruikt src/lib/basisvormen.js.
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
  {
    // buik op z = 50 (Ø100), hals op z = 100 (Ø40)
    id: 'vaas', label: 'Vaas',
    make: () => draw([0, 0]).hLineTo(30).smoothSplineTo([50, 50], { startTangent: [1, 1], endTangent: [0, 1] }).smoothSplineTo([20, 100], { startTangent: [0, 1], endTangent: [0, 1] })
      .smoothSplineTo([30, 120], { startTangent: [0, 1], endTangent: [1, 1] }).hLineTo(0).close().sketchOnPlane('XZ').revolve([0, 0, 1]),
  },
];
