import test from 'node:test';
import assert from 'node:assert/strict';
import { findSecretSantaAssignments } from '../src/matcher.js';

function assertValidMatching(ids, assignments, exclusions = []) {
  assert.equal(assignments.size, ids.length, 'Every participant must be assigned a recipient');
  const receivers = new Set(assignments.values());
  assert.equal(receivers.size, ids.length, 'Every participant must receive exactly one gift');

  const blocked = new Map(ids.map((id) => [id, new Set([id])]));
  for (const ex of exclusions) {
    blocked.get(ex.giverId).add(ex.excludedId);
  }

  for (const id of ids) {
    const target = assignments.get(id);
    assert.ok(ids.includes(target), 'Target must be a valid participant');
    assert.ok(!blocked.get(id).has(target), `Invalid assignment ${id} -> ${target}`);
  }
}

test('rejects fewer than 2 participants', () => {
  assert.throws(() => findSecretSantaAssignments([]), /at least 2/i);
  assert.throws(() => findSecretSantaAssignments([1]), /at least 2/i);
});

test('assigns valid reciprocal swap for 2 participants', () => {
  const ids = [1, 2];
  const result = findSecretSantaAssignments(ids);
  assertValidMatching(ids, result);
  assert.equal(result.get(1), 2);
  assert.equal(result.get(2), 1);
});

test('respects mutual couple exclusions for 4 participants', () => {
  const ids = [1, 2, 3, 4];
  const exclusions = [
    { giverId: 1, excludedId: 2 },
    { giverId: 2, excludedId: 1 },
    { giverId: 3, excludedId: 4 },
    { giverId: 4, excludedId: 3 },
  ];

  for (let run = 0; run < 20; run++) {
    const result = findSecretSantaAssignments(ids, exclusions);
    assertValidMatching(ids, result, exclusions);
  }
});

test('handles asymmetric tight constraint graph without false failure', () => {
  const ids = [1, 2, 3, 4, 5];
  // Force a unique cycle-like path with tight exclusions
  const exclusions = [
    { giverId: 1, excludedId: 3 },
    { giverId: 1, excludedId: 4 },
    { giverId: 1, excludedId: 5 }, // 1 can only give to 2
    { giverId: 2, excludedId: 1 },
    { giverId: 2, excludedId: 4 },
    { giverId: 2, excludedId: 5 }, // 2 can only give to 3
  ];
  const result = findSecretSantaAssignments(ids, exclusions);
  assertValidMatching(ids, result, exclusions);
  assert.equal(result.get(1), 2);
  assert.equal(result.get(2), 3);
});

test('detects impossible matching caused by exclusions', () => {
  const ids = [1, 2, 3];
  const exclusions = [
    { giverId: 1, excludedId: 2 },
    { giverId: 1, excludedId: 3 },
  ];
  assert.throws(() => findSecretSantaAssignments(ids, exclusions), /No valid Secret Santa matching/i);
});

test('detects Hall bottleneck where two givers share only one valid receiver', () => {
  const ids = [1, 2, 3, 4];
  // Both 1 and 2 can only give to 3
  const exclusions = [
    { giverId: 1, excludedId: 2 },
    { giverId: 1, excludedId: 4 },
    { giverId: 2, excludedId: 1 },
    { giverId: 2, excludedId: 4 },
  ];
  assert.throws(() => findSecretSantaAssignments(ids, exclusions), /No valid Secret Santa matching/i);
});
