import { describe, expect, it } from 'vitest';
import { encodeQrMatrix } from '../utils/qrCode';

function assertFinderAt(matrix: boolean[][], top: number, left: number) {
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const outer = r === 0 || r === 6 || c === 0 || c === 6;
      const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      expect(matrix[top + r][left + c]).toBe(outer || inner);
    }
  }
}

describe('encodeQrMatrix', () => {
  it('produces valid Version 1 square matrix with finder patterns for short codes', () => {
    const matrix = encodeQrMatrix('https://ir.app/1');
    expect(matrix.length).toBe(21);
    expect(matrix.every((row) => row.length === 21)).toBe(true);
    assertFinderAt(matrix, 0, 0);
    assertFinderAt(matrix, 0, 14);
    assertFinderAt(matrix, 14, 0);
  });

  it('encodes standard Iron Routine invite links cleanly within Version 5/6', () => {
    const url = 'https://iron-routine-app.vercel.app/invite?c=ABCD1234EFGH&nick=szymon';
    const matrix = encodeQrMatrix(url);
    expect(matrix.length).toBe(33); // Version 4 holds up to 78 data bytes
    expect(matrix.every((row) => row.length === 33)).toBe(true);
    assertFinderAt(matrix, 0, 0);
    assertFinderAt(matrix, 0, 26);
    assertFinderAt(matrix, 26, 0);
    // Dark module invariant at (4*v + 9, 8) -> (25, 8)
    expect(matrix[25][8]).toBe(true);
  });

  it('is deterministic for identical payloads', () => {
    const a = encodeQrMatrix('ironroutine://add-friend?c=XYZ987&nick=alex');
    const b = encodeQrMatrix('ironroutine://add-friend?c=XYZ987&nick=alex');
    expect(a).toEqual(b);
  });
});
