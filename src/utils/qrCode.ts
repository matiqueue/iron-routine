/**
 * Pure-TypeScript ISO/IEC 18004 QR Code matrix generator (Byte mode, EC Level L, Versions 1–6).
 * Zero external runtime dependencies so QR invites render offline and on all React Native Hermes builds.
 */

interface QrVersionSpec {
  version: number;
  totalCodewords: number;
  dataCodewordsPerBlock: number;
  ecCodewordsPerBlock: number;
  numBlocks: number;
  alignPositions: number[];
}

const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, totalCodewords: 26, dataCodewordsPerBlock: 19, ecCodewordsPerBlock: 7, numBlocks: 1, alignPositions: [] },
  { version: 2, totalCodewords: 44, dataCodewordsPerBlock: 34, ecCodewordsPerBlock: 10, numBlocks: 1, alignPositions: [6, 18] },
  { version: 3, totalCodewords: 70, dataCodewordsPerBlock: 55, ecCodewordsPerBlock: 15, numBlocks: 1, alignPositions: [6, 22] },
  { version: 4, totalCodewords: 100, dataCodewordsPerBlock: 80, ecCodewordsPerBlock: 20, numBlocks: 1, alignPositions: [6, 26] },
  { version: 5, totalCodewords: 134, dataCodewordsPerBlock: 108, ecCodewordsPerBlock: 26, numBlocks: 1, alignPositions: [6, 30] },
  { version: 6, totalCodewords: 172, dataCodewordsPerBlock: 68, ecCodewordsPerBlock: 18, numBlocks: 2, alignPositions: [6, 34] },
];

// Precompute GF(256) exp & log tables for polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const factor = [1, GF_EXP[i]];
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      for (let k = 0; k < factor.length; k += 1) {
        next[j + k] ^= gfMul(poly[j], factor[k]);
      }
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.shift();
    res.push(0);
    if (factor !== 0) {
      for (let i = 0; i < ecCount; i += 1) {
        res[i] ^= gfMul(gen[i + 1], factor);
      }
    }
  }
  return res;
}

function utf8Bytes(str: string): number[] {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(str));
  }
  const out: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return out;
}

function appendBits(bits: number[], val: number, count: number): void {
  for (let i = count - 1; i >= 0; i -= 1) {
    bits.push((val >>> i) & 1);
  }
}

function buildCodewords(bytes: number[], spec: QrVersionSpec): number[] {
  const totalDataCodewords = spec.dataCodewordsPerBlock * spec.numBlocks;
  const bits: number[] = [];
  appendBits(bits, 0b0100, 4); // Byte mode
  appendBits(bits, bytes.length, 8); // Char count indicator (v1..v9 Byte mode = 8 bits)
  for (const b of bytes) appendBits(bits, b, 8);

  const maxBits = totalDataCodewords * 8;
  const terminatorLen = Math.min(4, maxBits - bits.length);
  appendBits(bits, 0, terminatorLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    dataCodewords.push(byte);
  }

  let padIdx = 0;
  while (dataCodewords.length < totalDataCodewords) {
    dataCodewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx += 1;
  }

  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < spec.numBlocks; b += 1) {
    const start = b * spec.dataCodewordsPerBlock;
    const block = dataCodewords.slice(start, start + spec.dataCodewordsPerBlock);
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecCodewordsPerBlock));
  }

  const finalCodewords: number[] = [];
  for (let i = 0; i < spec.dataCodewordsPerBlock; i += 1) {
    for (let b = 0; b < spec.numBlocks; b += 1) {
      finalCodewords.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (let b = 0; b < spec.numBlocks; b += 1) {
      finalCodewords.push(ecBlocks[b][i]);
    }
  }
  return finalCodewords;
}

function getFormatInfoBits(maskPattern: number): number {
  // EC Level L = 0b01
  const data = (0b01 << 3) | (maskPattern & 0x7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function applyMaskRule(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: boolean[][]): number {
  const n = grid.length;
  let score = 0;

  // Rule 1: 5+ consecutive same-color modules in rows & cols
  for (let r = 0; r < n; r += 1) {
    let runRow = 1;
    let runCol = 1;
    for (let i = 1; i < n; i += 1) {
      if (grid[r][i] === grid[r][i - 1]) {
        runRow += 1;
        if (runRow === 5) score += 3;
        else if (runRow > 5) score += 1;
      } else {
        runRow = 1;
      }
      if (grid[i][r] === grid[i - 1][r]) {
        runCol += 1;
        if (runCol === 5) score += 3;
        else if (runCol > 5) score += 1;
      } else {
        runCol = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const val = grid[r][c];
      if (grid[r][c + 1] === val && grid[r + 1][c] === val && grid[r + 1][c + 1] === val) {
        score += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns
  const matchFinderLike = (arr: boolean[]): number => {
    let hits = 0;
    for (let i = 0; i <= arr.length - 11; i += 1) {
      const pat1 =
        arr[i] &&
        !arr[i + 1] &&
        arr[i + 2] &&
        arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        !arr[i + 7] &&
        !arr[i + 8] &&
        !arr[i + 9] &&
        !arr[i + 10];
      const pat2 =
        !arr[i] &&
        !arr[i + 1] &&
        !arr[i + 2] &&
        !arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        arr[i + 7] &&
        arr[i + 8] &&
        !arr[i + 9] &&
        arr[i + 10];
      if (pat1 || pat2) hits += 40;
    }
    return hits;
  };
  for (let i = 0; i < n; i += 1) {
    score += matchFinderLike(grid[i]);
    const col: boolean[] = [];
    for (let r = 0; r < n; r += 1) col.push(grid[r][i]);
    score += matchFinderLike(col);
  }

  // Rule 4: dark module balance
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c]) dark += 1;
    }
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  score += k * 10;

  return score;
}

/**
 * Generates an ISO/IEC 18004 QR Code matrix (`true` = dark module).
 */
export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = utf8Bytes(text);
  const spec =
    VERSION_SPECS.find((s) => s.dataCodewordsPerBlock * s.numBlocks - 2 >= bytes.length) ||
    VERSION_SPECS[VERSION_SPECS.length - 1];
  const clampedBytes = bytes.slice(0, spec.dataCodewordsPerBlock * spec.numBlocks - 2);
  const size = 21 + (spec.version - 1) * 4;

  const isFunction = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const baseModules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  const setFunction = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    isFunction[r][c] = true;
    baseModules[r][c] = dark;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const onInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        const inSeparator = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        setFunction(r, c, !inSeparator && (onOuter || onInner));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  for (const rCenter of spec.alignPositions) {
    for (const cCenter of spec.alignPositions) {
      if (
        (rCenter <= 8 && cCenter <= 8) ||
        (rCenter <= 8 && cCenter >= size - 9) ||
        (rCenter >= size - 9 && cCenter <= 8)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunction(rCenter + dr, cCenter + dc, dist === 0 || dist === 2);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    if (!isFunction[6][i]) setFunction(6, i, dark);
    if (!isFunction[i][6]) setFunction(i, 6, dark);
  }

  // Dark module & reserve format areas
  setFunction(size - 8, 8, true);
  for (let i = 0; i < 9; i += 1) {
    if (!isFunction[8][i]) isFunction[8][i] = true;
    if (!isFunction[i][8]) isFunction[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    if (!isFunction[8][size - 1 - i]) isFunction[8][size - 1 - i] = true;
    if (i < 7 && !isFunction[size - 1 - i][8]) isFunction[size - 1 - i][8] = true;
  }

  const codewords = buildCodewords(clampedBytes, spec);
  const bitStream: number[] = [];
  for (const cw of codewords) appendBits(bitStream, cw, 8);

  // Place data bits in zigzag
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (!isFunction[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
          bitIdx += 1;
          baseModules[r][c] = bit === 1;
        }
      }
    }
    upward = !upward;
  }

  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestGrid = baseModules;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunction[r][c] ? val : applyMaskRule(mask, r, c) ? !val : val))
    );

    const fmt = getFormatInfoBits(mask);
    for (let i = 0; i < 15; i += 1) {
      const bit = ((fmt >>> (14 - i)) & 1) === 1;
      // Horizontal / vertical around top-left
      if (i < 6) candidate[8][i] = bit;
      else if (i < 8) candidate[8][i + 1] = bit;
      else candidate[14 - i][8] = bit;

      // Vertical bottom-left / horizontal top-right
      if (i < 7) candidate[size - 1 - i][8] = bit;
      else candidate[8][size - 15 + i] = bit;
    }

    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  void bestMask;
  return bestGrid;
}
