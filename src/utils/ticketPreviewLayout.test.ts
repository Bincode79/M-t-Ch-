import {
  TICKET_EXPORT_WIDTH_PX,
} from '../constants/ticketLayout';
import {
  bumpZoomPercent,
  clampPreviewLayoutWidth,
  computePreviewDisplayScale,
  computePreviewStageSize,
  zoomPercentToScale,
} from './ticketPreviewLayout';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
}

check('clamp width min', clampPreviewLayoutWidth(400), 460);
check('clamp width max', clampPreviewLayoutWidth(1200), 900);
check('width 600', clampPreviewLayoutWidth(600), 600);
check('width 700', clampPreviewLayoutWidth(700), 700);
check('width 900', clampPreviewLayoutWidth(900), 900);

check('zoom 70%', zoomPercentToScale(70), 0.7);
check('zoom 100%', zoomPercentToScale(100), 1);
check('zoom 125%', zoomPercentToScale(125), 1.25);
check('zoom 150%', zoomPercentToScale(150), 1.5);

check(
  'manual 125% at 700px',
  computePreviewDisplayScale({
    fitMode: 'manual',
    layoutWidthPx: 700,
    manualZoomScale: 1.25,
    availableWidthPx: 800,
  }),
  1.25,
);

check(
  'auto fit 700 in 700px',
  computePreviewDisplayScale({
    fitMode: 'auto',
    layoutWidthPx: 700,
    manualZoomScale: 1,
    availableWidthPx: 700,
  }),
  1,
);

check(
  'auto fit caps at 150%',
  computePreviewDisplayScale({
    fitMode: 'auto',
    layoutWidthPx: 460,
    manualZoomScale: 1,
    availableWidthPx: 900,
  }),
  1.5,
);

check(
  'auto shrinks below 70% on phone',
  Math.round(
    computePreviewDisplayScale({
      fitMode: 'auto',
      layoutWidthPx: 900,
      manualZoomScale: 1,
      availableWidthPx: 360,
    }) * 100,
  ),
  40,
);

check('stage 600px at 150%', computePreviewStageSize(600, 1019, 1.5), { widthPx: 900, heightPx: 1529 });
check('stage 600px at 70%', computePreviewStageSize(600, 1000, 0.7), { widthPx: 420, heightPx: 700 });
check('stage 460px at auto cap', computePreviewStageSize(460, 1292, 1.4413), { widthPx: 663, heightPx: 1863 });
check('stage ignores non-finite scale', computePreviewStageSize(700, 800, Number.NaN), { widthPx: 700, heightPx: 800 });

check('bump zoom +5', bumpZoomPercent(100, 5), 105);
check('bump zoom clamp max', bumpZoomPercent(148, 5), 150);
check('export width fits a phone screen', TICKET_EXPORT_WIDTH_PX, 600);

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);