/** `toCssRect` gives the correctly rotated bounding box, but content drawn inside it (text
 * glyphs, images) still renders in normal unrotated screen orientation by default. This computes
 * the natural (pre-rotation) box size and a CSS transform that, applied to an absolutely
 * positioned element centered in the rotated box, spins the content to match the page. */
export function rotatedContentBox(
  rect: { width: number; height: number },
  rotation: 0 | 90 | 180 | 270,
): { naturalWidth: number; naturalHeight: number; style: { position: 'absolute'; left: string; top: string; transform: string } } {
  const swapped = rotation === 90 || rotation === 270;
  return {
    naturalWidth: swapped ? rect.height : rect.width,
    naturalHeight: swapped ? rect.width : rect.height,
    style: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
    },
  };
}

export interface PageFrame {
  cssWidth: number;
  cssHeight: number;
  toCss(x: number, y: number): { x: number; y: number };
  toCssRect(x: number, y: number, width: number, height: number): { left: number; top: number; width: number; height: number };
  toPdf(cssX: number, cssY: number): { x: number; y: number };
}

/** Maps between PDF user-space (origin bottom-left, y-up) and on-screen CSS pixel space
 * (origin top-left, y-down), honoring the page's clockwise display rotation and current zoom.
 * Used uniformly for real and blank pages so overlay placement and pointer hit-testing agree
 * with each other and with the rasterized canvas produced by pdf.js. */
export function makePageFrame(
  pdfWidth: number,
  pdfHeight: number,
  rotation: 0 | 90 | 180 | 270,
  scale: number,
): PageFrame {
  const s = scale;
  const W = pdfWidth;
  const H = pdfHeight;
  let cssWidth: number;
  let cssHeight: number;
  let toCss: (x: number, y: number) => { x: number; y: number };
  let toPdf: (X: number, Y: number) => { x: number; y: number };

  switch (rotation) {
    case 90:
      cssWidth = H * s;
      cssHeight = W * s;
      toCss = (x, y) => ({ x: y * s, y: x * s });
      toPdf = (X, Y) => ({ x: Y / s, y: X / s });
      break;
    case 180:
      cssWidth = W * s;
      cssHeight = H * s;
      toCss = (x, y) => ({ x: (W - x) * s, y: y * s });
      toPdf = (X, Y) => ({ x: W - X / s, y: Y / s });
      break;
    case 270:
      cssWidth = H * s;
      cssHeight = W * s;
      toCss = (x, y) => ({ x: (H - y) * s, y: (W - x) * s });
      toPdf = (X, Y) => ({ x: W - Y / s, y: H - X / s });
      break;
    default:
      cssWidth = W * s;
      cssHeight = H * s;
      toCss = (x, y) => ({ x: x * s, y: (H - y) * s });
      toPdf = (X, Y) => ({ x: X / s, y: H - Y / s });
      break;
  }

  const toCssRect = (x: number, y: number, width: number, height: number) => {
    const p1 = toCss(x, y);
    const p2 = toCss(x + width, y + height);
    return {
      left: Math.min(p1.x, p2.x),
      top: Math.min(p1.y, p2.y),
      width: Math.abs(p2.x - p1.x),
      height: Math.abs(p2.y - p1.y),
    };
  };

  return { cssWidth, cssHeight, toCss, toCssRect, toPdf };
}
