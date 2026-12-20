import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HEX_CODES,
  MATRIX_SIZE,
  SEQUENCE_LENGTH,
  BUFFER_SIZE,
  createBreachPuzzle,
  createBreachState,
  isCellSelectable,
  selectCell,
  expireBreach,
  hasContiguousMatch,
  getMatchedPrefixLength,
  parseHiddenIds,
  serializeHiddenIds,
} from '../public/js/breach.js';

function makeSeededRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('createBreachPuzzle generates 5x5 hex matrix, 3-byte sequence, distinct solutionPath, and always wins across 50 puzzles', () => {
  const rng = makeSeededRng(2077);

  for (let i = 0; i < 50; i += 1) {
    const puzzle = createBreachPuzzle({ rng });
    assert.equal(puzzle.matrix.length, MATRIX_SIZE);
    for (const row of puzzle.matrix) {
      assert.equal(row.length, MATRIX_SIZE);
      for (const code of row) {
        assert.ok(HEX_CODES.includes(code), `Unexpected hex code: ${code}`);
      }
    }

    assert.equal(puzzle.sequence.length, SEQUENCE_LENGTH);
    assert.equal(puzzle.solutionPath.length, SEQUENCE_LENGTH);
    assert.equal(puzzle.bufferSize, BUFFER_SIZE);
    assert.equal(puzzle.solutionPath[0].row, 0);

    // Distinct cells in solutionPath
    const cellKeys = new Set(puzzle.solutionPath.map((c) => `${c.row},${c.col}`));
    assert.equal(cellKeys.size, SEQUENCE_LENGTH);

    // Walking solutionPath must always win
    let state = createBreachState(puzzle);
    assert.equal(state.status, 'ready');
    for (const step of puzzle.solutionPath) {
      assert.equal(isCellSelectable(state, step.row, step.col), true);
      const res = selectCell(state, step.row, step.col);
      assert.equal(res.ok, true);
      state = res.state;
    }
    assert.equal(state.status, 'won');
    assert.equal(state.reason, 'DAEMON_UPLOADED');
  }
});

test('selectCell enforces alternating Row -> Col -> Row rules, off-axis rejection, and spent-cell rejection', () => {
  const puzzle = {
    matrix: [
      ['BD', '1C', '55', 'E9', '7A'],
      ['FF', 'BD', '1C', '55', 'E9'],
      ['7A', 'FF', 'BD', '1C', '55'],
      ['E9', '7A', 'FF', 'BD', '1C'],
      ['55', 'E9', '7A', 'FF', 'BD'],
    ],
    sequence: ['1C', 'BD', '55'],
    bufferSize: 5,
  };

  let state = createBreachState(puzzle);

  // Row 0 is active initially; Row 1 must be rejected
  assert.equal(isCellSelectable(state, 1, 1), false);
  const wrongAxis1 = selectCell(state, 1, 1);
  assert.equal(wrongAxis1.ok, false);
  assert.equal(wrongAxis1.code, 'WRONG_AXIS');

  // Select (0, 1) -> '1C', next axis becomes Col 1
  const s1 = selectCell(state, 0, 1);
  assert.equal(s1.ok, true);
  state = s1.state;
  assert.equal(state.status, 'active');
  assert.equal(state.axis, 'col');
  assert.equal(state.activeIndex, 1);

  // Spent cell (0, 1) must be rejected even though it is in Col 1
  assert.equal(isCellSelectable(state, 0, 1), false);
  const spentRes = selectCell(state, 0, 1);
  assert.equal(spentRes.ok, false);
  assert.equal(spentRes.code, 'CELL_SPENT');

  // Off-column cell (1, 2) must be rejected
  const wrongAxis2 = selectCell(state, 1, 2);
  assert.equal(wrongAxis2.ok, false);
  assert.equal(wrongAxis2.code, 'WRONG_AXIS');

  // Select (1, 1) -> 'BD', next axis becomes Row 1
  const s2 = selectCell(state, 1, 1);
  assert.equal(s2.ok, true);
  state = s2.state;
  assert.equal(state.axis, 'row');
  assert.equal(state.activeIndex, 1);

  // Select (1, 3) -> '55' -> immediate win
  const s3 = selectCell(state, 1, 3);
  assert.equal(s3.ok, true);
  state = s3.state;
  assert.equal(state.status, 'won');

  // Post-terminal clicks rejected
  const afterWin = selectCell(state, 2, 3);
  assert.equal(afterWin.ok, false);
  assert.equal(afterWin.code, 'BREACH_ENDED');
});

test('Contiguous subsequence match wins at buffer offsets 0, 1, and 2; non-contiguous does not win', () => {
  const seq = ['BD', '1C', '55'];

  // Offset 0: [BD, 1C, 55]
  assert.equal(hasContiguousMatch(['BD', '1C', '55'], seq), true);
  // Offset 1: [FF, BD, 1C, 55]
  assert.equal(hasContiguousMatch(['FF', 'BD', '1C', '55'], seq), true);
  // Offset 2: [FF, E9, BD, 1C, 55]
  assert.equal(hasContiguousMatch(['FF', 'E9', 'BD', '1C', '55'], seq), true);
  // Non-contiguous: [BD, FF, 1C, 55]
  assert.equal(hasContiguousMatch(['BD', 'FF', '1C', '55'], seq), false);

  // Play through offset-2 win in a 5-slot buffer
  const puzzle = {
    matrix: [
      ['FF', 'E9', '7A', '55', '1C'],
      ['E9', 'BD', '1C', '55', '7A'],
      ['7A', '1C', '55', 'E9', 'BD'],
      ['55', 'FF', 'BD', '1C', '55'],
      ['1C', '7A', 'E9', 'FF', 'BD'],
    ],
    sequence: ['BD', '1C', '55'],
    bufferSize: 5,
  };

  let state = createBreachState(puzzle);
  // (0,0)=FF -> (1,0)=E9 -> (1,1)=BD -> (2,1)=1C -> (2,2)=55
  const moves = [
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 1],
    [2, 2],
  ];
  for (let i = 0; i < moves.length; i += 1) {
    const [r, c] = moves[i];
    const res = selectCell(state, r, c);
    assert.equal(res.ok, true);
    state = res.state;
    if (i < moves.length - 1) {
      assert.equal(state.status, 'active');
    }
  }
  assert.equal(state.status, 'won');
  assert.deepEqual(state.buffer, ['FF', 'E9', 'BD', '1C', '55']);
});

test('Buffer-full loss without match and timeout loss via expireBreach', () => {
  const puzzle = {
    matrix: [
      ['FF', 'FF', 'FF', 'FF', 'FF'],
      ['FF', 'FF', 'FF', 'FF', 'FF'],
      ['FF', 'FF', 'FF', 'FF', 'FF'],
      ['FF', 'FF', 'FF', 'FF', 'FF'],
      ['FF', 'FF', 'FF', 'FF', 'FF'],
    ],
    sequence: ['BD', '1C', '55'],
    bufferSize: 5,
  };

  // Buffer-full loss
  let state = createBreachState(puzzle);
  const moves = [
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 1],
    [2, 2],
  ];
  for (const [r, c] of moves) {
    state = selectCell(state, r, c).state;
  }
  assert.equal(state.status, 'lost');
  assert.equal(state.reason, 'BUFFER_FULL');
  assert.equal(selectCell(state, 3, 2).code, 'BREACH_ENDED');

  // Timeout loss
  let timedState = createBreachState(puzzle);
  timedState = selectCell(timedState, 0, 0).state;
  assert.equal(timedState.status, 'active');
  timedState = expireBreach(timedState);
  assert.equal(timedState.status, 'lost');
  assert.equal(timedState.reason, 'TIMEOUT');
  assert.equal(selectCell(timedState, 1, 0).code, 'BREACH_ENDED');
});

test('getMatchedPrefixLength tracks live trailing prefix progress', () => {
  const seq = ['BD', '1C', '55'];
  assert.equal(getMatchedPrefixLength([], seq), 0);
  assert.equal(getMatchedPrefixLength(['FF'], seq), 0);
  assert.equal(getMatchedPrefixLength(['FF', 'BD'], seq), 1);
  assert.equal(getMatchedPrefixLength(['FF', 'BD', '1C'], seq), 2);
  assert.equal(getMatchedPrefixLength(['FF', 'BD', '1C', 'E9'], seq), 0);
  assert.equal(getMatchedPrefixLength(['FF', 'BD', '1C', '55'], seq), 3);
});

test('parseHiddenIds and serializeHiddenIds handle corrupt JSON, invalid IDs, and deduplication', () => {
  assert.deepEqual([...parseHiddenIds(null)], []);
  assert.deepEqual([...parseHiddenIds('')], []);
  assert.deepEqual([...parseHiddenIds('{not-json')], []);
  assert.deepEqual([...parseHiddenIds('{"a":1}')], []);
  assert.deepEqual([...parseHiddenIds('[1, 2, -5, 0, 1.5, "3", null, 2, 10]')], [1, 2, 10]);

  assert.equal(serializeHiddenIds(new Set([10, 2, 10, -1, 0, 'bad', 3])), '[2,3,10]');
});
