import crypto from 'node:crypto';

function shuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function tryBipartiteMatching(participantIds, candidates) {
  const givers = shuffle(participantIds);
  const matchToReceiver = new Map();

  function dfs(giver, visited) {
    for (const receiver of candidates.get(giver)) {
      if (visited.has(receiver)) continue;
      visited.add(receiver);
      const currentGiver = matchToReceiver.get(receiver);
      if (currentGiver === undefined || dfs(currentGiver, visited)) {
        matchToReceiver.set(receiver, giver);
        return true;
      }
    }
    return false;
  }

  for (const giver of givers) {
    const visited = new Set();
    if (!dfs(giver, visited)) {
      return null;
    }
  }

  const assignments = new Map();
  for (const [receiver, giver] of matchToReceiver.entries()) {
    assignments.set(giver, receiver);
  }
  return assignments;
}

function countTwoCycles(assignments) {
  let twoCycles = 0;
  for (const [giver, receiver] of assignments.entries()) {
    if (assignments.get(receiver) === giver && giver < receiver) {
      twoCycles++;
    }
  }
  return twoCycles;
}

/**
 * Compute a valid randomized Secret Santa bijection (derangement respecting exclusions).
 * Returns a Map<giverId, receiverId>, or throws an Error with statusCode 400 if impossible.
 */
export function findSecretSantaAssignments(participantIds, exclusions = []) {
  if (!Array.isArray(participantIds) || participantIds.length < 2) {
    const err = new Error('Need at least 2 participants to draw Secret Santa names.');
    err.statusCode = 400;
    throw err;
  }

  const uniqueIds = [...new Set(participantIds)];
  if (uniqueIds.length !== participantIds.length) {
    const err = new Error('Duplicate participant IDs provided.');
    err.statusCode = 400;
    throw err;
  }

  const excludedByGiver = new Map(uniqueIds.map((id) => [id, new Set([id])]));
  for (const rule of exclusions) {
    const set = excludedByGiver.get(rule.giverId);
    if (set) set.add(rule.excludedId);
  }

  const buildCandidates = () => {
    const candidates = new Map();
    for (const giverId of uniqueIds) {
      const blocked = excludedByGiver.get(giverId);
      const allowed = uniqueIds.filter((receiverId) => !blocked.has(receiverId));
      if (allowed.length === 0) {
        const err = new Error('No valid Secret Santa matching exists with the current exclusion rules.');
        err.statusCode = 400;
        throw err;
      }
      candidates.set(giverId, shuffle(allowed));
    }
    return candidates;
  };

  let bestAssignment = null;
  let minTwoCycles = Infinity;
  const maxAttempts = uniqueIds.length >= 3 ? 6 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidateMap = buildCandidates();
    const result = tryBipartiteMatching(uniqueIds, candidateMap);
    if (!result) {
      const err = new Error('No valid Secret Santa matching exists with the current exclusion rules. Try removing a restriction.');
      err.statusCode = 400;
      throw err;
    }
    const twoCycles = countTwoCycles(result);
    if (twoCycles < minTwoCycles) {
      minTwoCycles = twoCycles;
      bestAssignment = result;
      if (twoCycles === 0) break;
    }
  }

  return bestAssignment;
}
