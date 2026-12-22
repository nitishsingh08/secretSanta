import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/server.js';

async function startTestServer() {
  const { server } = createAppServer({ dbPath: ':memory:' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

async function reqJson(baseUrl, path, { method = 'GET', body, playerToken, hostToken } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (playerToken) headers['X-Player-Token'] = playerToken;
  if (hostToken) headers['X-Host-Token'] = hostToken;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('full Secret Santa lifecycle: create, join, exclusions, draw, isolated reveals, gift status, reset', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  // 1. Health & static asset check
  const health = await reqJson(baseUrl, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /Glass Snow/);

  // 2. Host creates room
  const created = await reqJson(baseUrl, '/api/rooms', {
    method: 'POST',
    body: {
      title: 'Winter Cabin Swap',
      hostName: 'Alice',
      budget: '$30',
      eventDate: 'Dec 25',
      wishlist: 'Wool socks',
      pin: '1234',
    },
  });
  assert.equal(created.status, 201);
  const code = created.data.code;
  const hostToken = created.data.hostToken;
  const aliceToken = created.data.playerToken;
  assert.equal(code.length, 6);
  assert.equal(created.data.snapshot.room.isHost, true);
  assert.equal(created.data.snapshot.me.name, 'Alice');

  // 3. Players join & host adds one player manually
  const bobJoin = await reqJson(baseUrl, `/api/rooms/${code}/join`, {
    method: 'POST',
    body: { name: 'Bob', wishlist: 'Pour-over coffee', pin: '5678' },
  });
  assert.equal(bobJoin.status, 201);
  const bobToken = bobJoin.data.playerToken;

  const carolAdded = await reqJson(baseUrl, `/api/rooms/${code}/participants`, {
    method: 'POST',
    hostToken,
    playerToken: aliceToken,
    body: { name: 'Carol', wishlist: 'Board games' },
  });
  assert.equal(carolAdded.status, 201);
  const carolToken = carolAdded.data.inviteToken;

  const daveJoin = await reqJson(baseUrl, `/api/rooms/${code}/join`, {
    method: 'POST',
    body: { name: 'Dave', wishlist: 'Dark chocolate' },
  });
  assert.equal(daveJoin.status, 201);
  const daveToken = daveJoin.data.playerToken;

  // Duplicate name blocked
  const dup = await reqJson(baseUrl, `/api/rooms/${code}/join`, {
    method: 'POST',
    body: { name: 'bob' },
  });
  assert.equal(dup.status, 409);

  // 4. Add mutual exclusion between Alice and Bob
  const participants = daveJoin.data.snapshot.participants;
  const aliceId = participants.find((p) => p.name === 'Alice').id;
  const bobId = participants.find((p) => p.name === 'Bob').id;

  // Non-host cannot add exclusion
  const forbiddenEx = await reqJson(baseUrl, `/api/rooms/${code}/exclusions`, {
    method: 'POST',
    playerToken: bobToken,
    body: { giverId: aliceId, excludedId: bobId, bidirectional: true },
  });
  assert.equal(forbiddenEx.status, 403);

  const exRes = await reqJson(baseUrl, `/api/rooms/${code}/exclusions`, {
    method: 'POST',
    hostToken,
    playerToken: aliceToken,
    body: { giverId: aliceId, excludedId: bobId, bidirectional: true },
  });
  assert.equal(exRes.status, 201);
  assert.equal(exRes.data.snapshot.exclusions.length, 2);

  // 5. Public snapshot never leaks assignments
  const bobViewBefore = await reqJson(baseUrl, `/api/rooms/${code}`, { playerToken: bobToken });
  assert.equal(bobViewBefore.data.room.isHost, false);
  for (const p of bobViewBefore.data.participants) {
    assert.equal('assigned_to_id' in p, false);
    assert.equal('inviteToken' in p, false);
  }

  // 6. Host draws names
  const drawn = await reqJson(baseUrl, `/api/rooms/${code}/draw`, {
    method: 'POST',
    hostToken,
    playerToken: aliceToken,
  });
  assert.equal(drawn.status, 200);
  assert.equal(drawn.data.snapshot.room.status, 'drawn');
  assert.equal(drawn.data.snapshot.room.isHost, true);

  // 7. Each player reveals ONLY their own valid match
  const players = [
    { name: 'Alice', token: aliceToken },
    { name: 'Bob', token: bobToken },
    { name: 'Carol', token: carolToken },
    { name: 'Dave', token: daveToken },
  ];

  const matchedTargets = new Map();
  for (const p of players) {
    const rev = await reqJson(baseUrl, `/api/rooms/${code}/reveal`, { playerToken: p.token });
    assert.equal(rev.status, 200);
    assert.equal(rev.data.me.name, p.name);
    assert.notEqual(rev.data.match.name, p.name);
    matchedTargets.set(p.name, rev.data.match.name);
  }

  // Verify bijection & Alice <-> Bob exclusion respected
  assert.equal(new Set(matchedTargets.values()).size, 4);
  assert.notEqual(matchedTargets.get('Alice'), 'Bob');
  assert.notEqual(matchedTargets.get('Bob'), 'Alice');

  // Rejoin with Name + PIN works & wrong PIN rejected
  const badPin = await reqJson(baseUrl, `/api/rooms/${code}/rejoin`, {
    method: 'POST',
    body: { name: 'Bob', pin: '0000' },
  });
  assert.equal(badPin.status, 403);

  const goodPin = await reqJson(baseUrl, `/api/rooms/${code}/rejoin`, {
    method: 'POST',
    body: { name: 'Bob', pin: '5678' },
  });
  assert.equal(goodPin.status, 200);
  assert.equal(goodPin.data.playerToken, bobToken);

  // 8. Gift progress & live wishlist update
  const wishUpdate = await reqJson(baseUrl, `/api/rooms/${code}/me`, {
    method: 'PATCH',
    playerToken: carolToken,
    body: { wishlist: 'Board games or herbal tea' },
  });
  assert.equal(wishUpdate.status, 200);

  const statusUpdate = await reqJson(baseUrl, `/api/rooms/${code}/me/status`, {
    method: 'PATCH',
    playerToken: bobToken,
    body: { giftStatus: 'wrapped' },
  });
  assert.equal(statusUpdate.status, 200);
  assert.equal(statusUpdate.data.snapshot.me.giftStatus, 'wrapped');

  // 9. Reset back to lobby clears assignments
  const reset = await reqJson(baseUrl, `/api/rooms/${code}/reset`, {
    method: 'POST',
    hostToken,
    playerToken: aliceToken,
  });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.snapshot.room.status, 'lobby');

  const revealAfterReset = await reqJson(baseUrl, `/api/rooms/${code}/reveal`, {
    playerToken: aliceToken,
  });
  assert.equal(revealAfterReset.status, 409);
});

test('broadcasts real-time SSE room-update events when players join or draw', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  const created = await reqJson(baseUrl, '/api/rooms', {
    method: 'POST',
    body: { title: 'SSE Party', hostName: 'Host' },
  });
  const code = created.data.code;
  const hostToken = created.data.hostToken;

  const controller = new AbortController();
  t.after(() => controller.abort());

  const sseRes = await fetch(`${baseUrl}/api/rooms/${code}/events?hostToken=${encodeURIComponent(hostToken)}`, {
    signal: controller.signal,
  });
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);

  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  async function nextEvent(expectedReason) {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const idx = buffer.indexOf('\n\n');
      if (idx !== -1) {
        const chunk = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const dataLine = chunk.split('\n').find((line) => line.startsWith('data: '));
        if (dataLine) {
          const parsed = JSON.parse(dataLine.slice(6));
          if (!expectedReason || parsed.reason === expectedReason) return parsed;
        }
        continue;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error('SSE stream ended unexpectedly');
      buffer += decoder.decode(value, { stream: true });
    }
    throw new Error(`Timed out waiting for SSE event ${expectedReason}`);
  }

  const connectedEvt = await nextEvent('connected');
  assert.equal(connectedEvt.snapshot.participants.length, 1);

  const joinRes = await reqJson(baseUrl, `/api/rooms/${code}/join`, {
    method: 'POST',
    body: { name: 'Guest' },
  });
  assert.equal(joinRes.status, 201);

  const joinedEvt = await nextEvent('player-joined');
  assert.equal(joinedEvt.snapshot.participants.length, 2);
});

