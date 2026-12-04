import qrcode from "qrcode-generator";

export interface QrSvg {
  /** Modules per side, without the quiet zone. */
  size: number;
  /** One SVG path covering every dark module, in module units (viewBox 0 0 size size). */
  path: string;
}

/**
 * Encodes text as a QR code (error correction M, smallest version that fits).
 * Returns a single path so the poster can draw it crisply at any print size.
 */
export function qrSvg(text: string): QrSvg {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (qr.isDark(row, col)) path += `M${col} ${row}h1v1h-1z`;
    }
  }
  return { size, path };
}
