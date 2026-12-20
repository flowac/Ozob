// Pure ESM Cyberpunk 2077 Breach Protocol engine + local hidden-ID storage helpers.
// Zero DOM/Node globals, deterministic with injectable rng.

export const HEX_CODES = Object.freeze(['BD', '1C', '55', 'E9', '7A', 'FF']);
export const MATRIX_SIZE = 5;
export const SEQUENCE_LENGTH = 3;
export const BUFFER_SIZE = 5;
export const BREACH_DURATION_MS = 30000;

function randomInt(max, rng) {
  const value = rng();
  const clamped = Number.isFinite(value) ? Math.min(Math.max(value, 0), 0.999999999999) : 0;
  return Math.floor(clamped * max);
}

export function createBreachPuzzle({ rng = Math.random } = {}) {
  const matrix = Array.from({ length: MATRIX_SIZE }, () =>
    Array.from({ length: MATRIX_SIZE }, () => HEX_CODES[randomInt(HEX_CODES.length, rng)]),
  );

  // Guaranteed solvable alternating path starting on Row 0 with zero duplicate cells:
  // (0, c0) -> (r1, c0) -> (r1, c2)
  const c0 = randomInt(MATRIX_SIZE, rng);
  const r1 = 1 + randomInt(MATRIX_SIZE - 1, rng);
  let c2 = randomInt(MATRIX_SIZE - 1, rng);
  if (c2 >= c0) c2 += 1;

  const solutionPath = [
    { row: 0, col: c0 },
    { row: r1, col: c0 },
    { row: r1, col: c2 },
  ];

  const sequence = solutionPath.map(({ row, col }) => matrix[row][col]);

  return {
    matrix,
    sequence,
    solutionPath,
    bufferSize: BUFFER_SIZE,
    durationMs: BREACH_DURATION_MS,
  };
}

export function createBreachState(puzzle) {
  return {
    matrix: puzzle.matrix.map((r) => [...r]),
    sequence: [...puzzle.sequence],
    bufferSize: puzzle.bufferSize ?? BUFFER_SIZE,
    status: 'ready', // 'ready' | 'active' | 'won' | 'lost'
    reason: null, // null | 'DAEMON_UPLOADED' | 'BUFFER_FULL' | 'TIMEOUT' | 'NO_MOVES'
    axis: 'row', // 'row' | 'col'
    activeIndex: 0,
    buffer: [],
    visited: [],
  };
}

function isVisited(visited, row, col) {
  return visited.some((cell) => cell.row === row && cell.col === col);
}

export function hasContiguousMatch(buffer, sequence) {
  if (!Array.isArray(buffer) || !Array.isArray(sequence) || sequence.length === 0) {
    return false;
  }
  if (buffer.length < sequence.length) return false;

  const maxStart = buffer.length - sequence.length;
  for (let start = 0; start <= maxStart; start += 1) {
    let allMatch = true;
    for (let i = 0; i < sequence.length; i += 1) {
      if (buffer[start + i] !== sequence[i]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

export function getMatchedPrefixLength(buffer, sequence) {
  if (!Array.isArray(buffer) || !Array.isArray(sequence) || sequence.length === 0) {
    return 0;
  }
  if (hasContiguousMatch(buffer, sequence)) {
    return sequence.length;
  }

  const maxLen = Math.min(buffer.length, sequence.length - 1);
  for (let len = maxLen; len >= 1; len -= 1) {
    let matches = true;
    for (let i = 0; i < len; i += 1) {
      if (buffer[buffer.length - len + i] !== sequence[i]) {
        matches = false;
        break;
      }
    }
    if (matches) return len;
  }
  return 0;
}

export function isCellSelectable(state, row, col) {
  if (!state || state.status === 'won' || state.status === 'lost') return false;
  const size = state.matrix.length;
  if (row < 0 || row >= size || col < 0 || col >= size) return false;
  if (isVisited(state.visited, row, col)) return false;
  return state.axis === 'row' ? row === state.activeIndex : col === state.activeIndex;
}

function hasAnySelectableCell(state) {
  const size = state.matrix.length;
  for (let i = 0; i < size; i += 1) {
    const row = state.axis === 'row' ? state.activeIndex : i;
    const col = state.axis === 'col' ? state.activeIndex : i;
    if (!isVisited(state.visited, row, col)) {
      return true;
    }
  }
  return false;
}

export function selectCell(state, row, col) {
  if (!state || state.status === 'won' || state.status === 'lost') {
    return { ok: false, code: 'BREACH_ENDED', state };
  }

  const size = state.matrix.length;
  if (
    !Number.isInteger(row) ||
    !Number.isInteger(col) ||
    row < 0 ||
    row >= size ||
    col < 0 ||
    col >= size
  ) {
    return { ok: false, code: 'OUT_OF_BOUNDS', state };
  }

  if (isVisited(state.visited, row, col)) {
    return { ok: false, code: 'CELL_SPENT', state };
  }

  const onAxis = state.axis === 'row' ? row === state.activeIndex : col === state.activeIndex;
  if (!onAxis) {
    return { ok: false, code: 'WRONG_AXIS', state };
  }

  const nextBuffer = [...state.buffer, state.matrix[row][col]];
  const nextVisited = [...state.visited, { row, col }];
  const nextAxis = state.axis === 'row' ? 'col' : 'row';
  const nextActiveIndex = state.axis === 'row' ? col : row;

  const nextState = {
    ...state,
    status: 'active',
    axis: nextAxis,
    activeIndex: nextActiveIndex,
    buffer: nextBuffer,
    visited: nextVisited,
  };

  if (hasContiguousMatch(nextBuffer, state.sequence)) {
    nextState.status = 'won';
    nextState.reason = 'DAEMON_UPLOADED';
  } else if (nextBuffer.length >= state.bufferSize) {
    nextState.status = 'lost';
    nextState.reason = 'BUFFER_FULL';
  } else if (!hasAnySelectableCell(nextState)) {
    nextState.status = 'lost';
    nextState.reason = 'NO_MOVES';
  }

  return { ok: true, state: nextState };
}

export function expireBreach(state) {
  if (!state || state.status === 'won' || state.status === 'lost') {
    return state;
  }
  return {
    ...state,
    status: 'lost',
    reason: 'TIMEOUT',
  };
}

export function parseHiddenIds(raw) {
  const result = new Set();
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return result;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return result;
    for (const item of parsed) {
      if (typeof item === 'number' && Number.isSafeInteger(item) && item > 0) {
        result.add(item);
      }
    }
  } catch {
    return new Set();
  }
  return result;
}

export function serializeHiddenIds(ids) {
  const clean = [];
  if (ids && typeof ids[Symbol.iterator] === 'function') {
    const seen = new Set();
    for (const item of ids) {
      if (typeof item === 'number' && Number.isSafeInteger(item) && item > 0 && !seen.has(item)) {
        seen.add(item);
        clean.push(item);
      }
    }
  }
  clean.sort((a, b) => a - b);
  return JSON.stringify(clean);
}
