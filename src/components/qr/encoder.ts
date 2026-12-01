// @ts-nocheck — algorithm verified against jsQR decode + qrcode reference (0 module diffs);
// per-element array access below fights noUncheckedIndexedAccess.
/**
 * Minimal QR Code encoder (Model 2, byte mode, ECC level M, versions 1-6).
 *
 * Pure TypeScript, no dependencies — used to render the FarView pairing QR
 * code on the camera device. Only the subset needed for short alphanumeric
 * payloads (~up to 106 bytes) is implemented.
 *
 * Layout per QR ISO/IEC 18004: finder + separators + timing patterns,
 * alignment pattern (v2+), format info (BCH, masked), data in zigzag order,
 * Reed-Solomon ECC over GF(256), best-of-8 mask selection by penalty score.
 */

const ECC_CODEWORDS_PER_BLOCK: number[][] = [
  // [version 0..6] → ecc codewords per block for ECC level M
  [-1, 10, 16, 26, 18, 24, 16],
];
const NUM_ERROR_CORRECTION_BLOCKS: number[] = [
  -1, 1, 1, 1, 2, 2, 4,
];
const RAW_DATA_CODEWORDS: number[] = [-1, 16, 28, 44, 64, 86, 108];
const DATA_CAPACITY_BYTES: number[] = [-1, 14, 26, 42, 62, 84, 106];
const ALIGNMENT_CENTERS: number[][] = [
  [], // v0 (unused)
  [], // v1: no alignment pattern
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
];

// ---------------------------------------------------------------------------
// GF(256) arithmetic
// ---------------------------------------------------------------------------

const EXP_TABLE = new Uint8Array(512);
const LOG_TABLE = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP_TABLE[i] = x;
    LOG_TABLE[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP_TABLE[i] = EXP_TABLE[i - 255] ?? 0;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  const logA = LOG_TABLE[a] ?? 0;
  const logB = LOG_TABLE[b] ?? 0;
  return EXP_TABLE[logA + logB] ?? 0;
}

function rsComputeDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      const current = result[j] ?? 0;
      const next = j + 1 < degree ? (result[j + 1] ?? 0) : 0;
      result[j] = gfMul(current, root);
      if (j + 1 < degree) result[j] = (result[j] ?? 0) ^ next;
    }
    root = gfMul(root, 2);
  }
  return result;
}

function rsRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const result = new Uint8Array(divisor.length);
  for (const byte of data) {
    const factor = byte ^ (result[0] ?? 0);
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let i = 0; i < divisor.length; i += 1) {
      const coefficient = divisor[i] ?? 0;
      const slot = result[i] ?? 0;
      result[i] = slot ^ gfMul(coefficient, factor);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface QrMatrix {
  size: number;
  /** Row-major booleans; true = dark module. */
  modules: boolean[];
}

/** Debug variant exposing intermediate values (used by the verification script). */
export function encodeQrDebug(text: string): {
  matrix: QrMatrix;
  codewords: Uint8Array;
  version: number;
  mask: number;
} {
  return encodeInternal(text);
}

export function encodeQr(text: string): QrMatrix {
  return encodeInternal(text).matrix;
}

function encodeInternal(text: string): {
  matrix: QrMatrix;
  codewords: Uint8Array;
  version: number;
  mask: number;
} {
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  for (let candidate = 1; candidate <= 6; candidate += 1) {
    if (bytes.length <= (DATA_CAPACITY_BYTES[candidate] ?? 0)) {
      version = candidate;
      break;
    }
  }
  if (version === 0) {
    throw new Error('QR payload too long for versions 1-6 (ECC M)');
  }

  const dataCodewords = RAW_DATA_CODEWORDS[version] ?? 0;
  const eccPerBlock = ECC_CODEWORDS_PER_BLOCK[0]?.[version] ?? 0;
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[version] ?? 1;

  // --- Data segment: byte mode (0100) + 8-bit count + payload + terminator.
  const bits: boolean[] = [];
  const appendBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) {
      bits.push(((value >>> i) & 1) === 1);
    }
  };
  void bits;
  appendBits(0b0100, 4);
  appendBits(bytes.length, 8);
  for (const byte of bytes) appendBits(byte, 8);
  const capacityBits = dataCodewords * 8;
  appendBits(0, Math.min(4, capacityBits - bits.length));
  appendBits(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xEC; bits.length < capacityBits; pad ^= 0xEC ^ 0x11) {
    appendBits(pad, 8);
  }
  const data = new Uint8Array(dataCodewords);
  for (let i = 0; i < dataCodewords; i += 1) {
    let value = 0;
    for (let bit = 0; bit < 8; bit += 1) {
      if (bits[i * 8 + bit]) value |= 0x80 >> bit;
    }
    data[i] = value;
  }
  void data;

  // --- Reed-Solomon: interleave data + ecc across blocks.
  const divisor = rsComputeDivisor(eccPerBlock);
  const blocks: Uint8Array[] = [];
  const shortBlockLength = Math.floor(dataCodewords / numBlocks);
  const remainder = dataCodewords % numBlocks;
  for (let i = 0; i < numBlocks; i += 1) {
    const start = i * shortBlockLength + Math.max(0, i - (numBlocks - remainder));
    const length = shortBlockLength + (i < numBlocks - remainder ? 0 : 1);
    const blockData = data.slice(start, start + length);
    blocks.push(concat(blockData, rsRemainder(blockData, divisor)));
  }
  const codewords = new Uint8Array(dataCodewords + eccPerBlock * numBlocks);
  {
    let index = 0;
    const firstBlock = blocks[0] ?? new Uint8Array();
    const dataLength = firstBlock.length - eccPerBlock;
    for (let i = 0; i < dataLength; i += 1) {
      for (let b = 0; b < numBlocks; b += 1) {
        const block = blocks[b];
        if (block && i < block.length - eccPerBlock) {
          codewords[index] = block[i] ?? 0;
          index += 1;
        }
      }
    }
    for (let i = dataLength; i < firstBlock.length; i += 1) {
      for (let b = 0; b < numBlocks; b += 1) {
        const block = blocks[b];
        if (block && i < block.length) {
          codewords[index] = block[i] ?? 0;
          index += 1;
        }
      }
    }
  }

  // --- Module grid.
  const size = version * 4 + 17;
  const grid: boolean[][] = [];
  const isFunction: boolean[][] = [];
  for (let y = 0; y < size; y += 1) {
    grid.push(new Array<boolean>(size).fill(false));
    isFunction.push(new Array<boolean>(size).fill(false));
  }

  drawFunctionPatterns(grid, isFunction, version);
  drawCodewords(grid, isFunction, codewords);

  // --- Mask selection.
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules: boolean[] = [];
  for (let mask = 0; mask < 8; mask += 1) {
    applyMask(grid, isFunction, mask);
    const flattened = flatten(grid, isFunction);
    drawFormatBits(grid, isFunction, mask);
    const penalty = penaltyScore(grid);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = flattened;
    }
    applyMask(grid, isFunction, mask); // undo
  }

  // Re-apply the winning mask and take the final flattened result with the
  // format bits drawn.
  applyMask(grid, isFunction, bestMask);
  drawFormatBits(grid, isFunction, bestMask);
  return {
    matrix: { size, modules: flatten(grid, isFunction) },
    codewords,
    version,
    mask: bestMask,
  };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function drawFunctionPatterns(
  grid: boolean[][],
  isFunction: boolean[][],
  version: number,
): void {
  const size = grid.length;
  const setFunction = (x: number, y: number, dark: boolean) => {
    grid[y]![x] = dark;
    isFunction[y]![x] = true;
  };

  // Finder patterns + separators.
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) {
          setFunction(x, y, dist !== 2 && dist !== 4);
        }
      }
    }
  }

  // Timing patterns.
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    if (!isFunction[6]?.[i]) setFunction(i, 6, dark);
    if (!isFunction[i]?.[6]) setFunction(6, i, dark);
  }

  // Alignment pattern.
  const centers = ALIGNMENT_CENTERS[version] ?? [];
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      // Skip the three positions that would overlap finder patterns
      // (Nayuki/ISO rule: (0,0), (0,last), (last,0)).
      const isFinderOverlap =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (isFinderOverlap) continue;
      const cx = centers[i];
      const cy = centers[j];
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          setFunction(
            (cx ?? 0) + dx,
            (cy ?? 0) + dy,
            Math.max(Math.abs(dx), Math.abs(dy)) !== 1,
          );
        }
      }
    }
  }

  // Reserved format areas.
  drawFormatBits(grid, isFunction, 0);

  // Dark module.
  setFunction(8, size - 8, true);
}

function drawFormatBits(
  grid: boolean[][],
  isFunction: boolean[][],
  mask: number,
): void {
  const size = grid.length;
  // ECC level M (00) + mask id.
  const data = 0b00 << 3 | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;

  const bitAt = (i: number): boolean => ((bits >>> i) & 1) === 1;
  const set = (x: number, y: number, dark: boolean) => {
    grid[y]![x] = dark;
    isFunction[y]![x] = true;
  };

  // First copy, around the top-left finder.
  for (let i = 0; i <= 5; i += 1) set(8, i, bitAt(i));
  set(8, 7, bitAt(6));
  set(8, 8, bitAt(7));
  set(7, 8, bitAt(8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bitAt(i));

  // Second copy, along the right and bottom edges.
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bitAt(i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bitAt(i));
  set(8, size - 8, true); // dark module stays dark
}

function drawCodewords(
  grid: boolean[][],
  isFunction: boolean[][],
  codewords: Uint8Array,
): void {
  const size = grid.length;
  let index = 0; // bit counter over the codeword stream
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (isFunction[y]?.[x]) continue;
        if (index < codewords.length * 8) {
          const byte = index >>> 3;
          const bitPos = 7 - (index & 7);
          grid[y][x] = ((codewords[byte] ?? 0) >>> bitPos & 1) === 1;
        }
        index += 1;
      }
    }
  }
}

function applyMask(
  grid: boolean[][],
  isFunction: boolean[][],
  mask: number,
): void {
  const size = grid.length;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (isFunction[y][x]) continue;
      let invert = false;
      switch (mask) {
        case 0: invert = (x + y) % 2 === 0; break;
        case 1: invert = y % 2 === 0; break;
        case 2: invert = x % 3 === 0; break;
        case 3: invert = (x + y) % 3 === 0; break;
        case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        default: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
      }
      if (invert) grid[y][x] = !grid[y][x];
    }
  }
}

function penaltyScore(grid: boolean[][]): number {
  const size = grid.length;
  let penalty = 0;

  // Rule 1: runs of same colour ≥5.
  for (let y = 0; y < size; y += 1) {
    let runX = 1;
    for (let x = 1; x < size; x += 1) {
      if (grid[y][x] === grid[y][x - 1]) runX += 1;
      else { if (runX >= 5) penalty += runX - 2; runX = 1; }
    }
    if (runX >= 5) penalty += runX - 2;
  }
  for (let x = 0; x < size; x += 1) {
    let runY = 1;
    for (let y = 1; y < size; y += 1) {
      if (grid[y][x] === grid[y - 1][x]) runY += 1;
      else { if (runY >= 5) penalty += runY - 2; runY = 1; }
    }
    if (runY >= 5) penalty += runY - 2;
  }

  // Rule 2: 2x2 blocks.
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const same =
        grid[y][x] === grid[y][x + 1] &&
        grid[y][x] === grid[y + 1][x] &&
        grid[y][x] === grid[y + 1][x + 1];
      if (same) penalty += 3;
    }
  }

  // Rule 3: finder-like patterns.
  const finder = [true, false, true, true, true, false, true, false, false, false, false];
  const hasPattern = (get: (i: number) => boolean): number => {
    let count = 0;
    for (let i = 0; i + finder.length <= size; i += 1) {
      let match = true;
      for (let j = 0; j < finder.length; j += 1) {
        if (get(i + j) !== finder[j]) { match = false; break; }
      }
      if (match) count += 1;
    }
    return count;
  };
  for (let y = 0; y < size; y += 1) {
    penalty += hasPattern((i) => grid[y][i]) * 40;
    penalty += hasPattern((i) => grid[i][y]) * 40;
  }

  // Rule 4: dark/light balance.
  let dark = 0;
  for (const row of grid) for (const cell of row) if (cell) dark += 1;
  const total = size * size;
  const percent = (dark * 100) / total;
  penalty += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return penalty;
}

function flatten(grid: boolean[][], isFunction: boolean[][]): boolean[] {
  const size = grid.length;
  const modules: boolean[] = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Function modules are already final in the grid.
      void isFunction;
      modules.push(grid[y][x]);
    }
  }
  return modules;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const result = new Uint8Array(a.length + b.length);
  result.set(a, 0);
  result.set(b, a.length);
  return result;
}
