import test from 'node:test';
import assert from 'node:assert/strict';
import { createMongoStore } from '../src/stores/mongo-store.js';
import { createAppServer } from '../src/server.js';

function createMemoryMongoCollection(uniqueKeys = []) {
  const docs = [];

  function matchesFilter(doc, filter = {}) {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$or') {
        if (!v.some((sub) => matchesFilter(doc, sub))) return false;
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if ('$ne' in v && doc[k] === v.$ne) return false;
        if ('$in' in v && !v.$in.includes(doc[k])) return false;
      } else if (doc[k] !== v) {
        return false;
      }
    }
    return true;
  }

  function applyProjection(doc, projection) {
    if (!projection) return { ...doc };
    const includeMode = Object.entries(projection).some(([k, v]) => k !== '_id' && v === 1);
    const out = {};
    if (includeMode) {
      for (const [k, v] of Object.entries(projection)) {
        if (v === 1 && k in doc) out[k] = doc[k];
      }
      if (projection._id !== 0 && '_id' in doc) out._id = doc._id;
    } else {
      for (const [k, v] of Object.entries(doc)) {
        if (projection[k] !== 0) out[k] = v;
      }
    }
    return out;
  }

  function checkUniques(candidate) {
    for (const keyFields of uniqueKeys) {
      const clash = docs.some((d) => keyFields.every((f) => d[f] === candidate[f]));
      if (clash) {
        const err = new Error('E11000 duplicate key');
        err.code = 11000;
        throw err;
      }
    }
  }

  return {
    async createIndex() {},
    async findOne(filter = {}, opts = {}) {
      const found = docs.find((d) => matchesFilter(d, filter));
      return found ? applyProjection(found, opts.projection) : null;
    },
    find(filter = {}, opts = {}) {
      let result = docs.filter((d) => matchesFilter(d, filter)).map((d) => applyProjection(d, opts.projection));
      return {
        sort(spec = {}) {
          const entries = Object.entries(spec);
          result.sort((a, b) => {
            for (const [k, dir] of entries) {
              const av = typeof a[k] === 'boolean' ? Number(a[k]) : a[k];
              const bv = typeof b[k] === 'boolean' ? Number(b[k]) : b[k];
              if (av !== bv) return (av < bv ? -1 : 1) * dir;
            }
            return 0;
          });
          return this;
        },
        async toArray() {
          return result;
        },
      };
    },
    async insertOne(doc) {
      const copy = { _id: docs.length + 1, ...doc };
      checkUniques(copy);
      docs.push(copy);
      return { acknowledged: true, insertedId: copy._id };
    },
    async updateOne(filter, update) {
      const target = docs.find((d) => matchesFilter(d, filter));
      if (!target) return { matchedCount: 0, modifiedCount: 0 };
      if (update.$set) Object.assign(target, update.$set);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async updateMany(filter, update) {
      let count = 0;
      for (const d of docs) {
        if (matchesFilter(d, filter)) {
          if (update.$set) Object.assign(d, update.$set);
          count++;
        }
      }
      return { matchedCount: count, modifiedCount: count };
    },
    async bulkWrite(ops) {
      for (const op of ops) {
        if (op.updateOne) {
          await this.updateOne(op.updateOne.filter, op.updateOne.update);
        }
      }
      return { ok: 1 };
    },
    async deleteOne(filter) {
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      docs.splice(idx, 1);
      return { deletedCount: 1 };
    },
    async deleteMany(filter) {
      let deletedCount = 0;
      for (let i = docs.length - 1; i >= 0; i--) {
        if (matchesFilter(docs[i], filter)) {
          docs.splice(i, 1);
          deletedCount++;
        }
      }
      return { deletedCount };
    },
    async countDocuments(filter) {
      return docs.filter((d) => matchesFilter(d, filter)).length;
    },
    async findOneAndUpdate(filter, update, opts = {}) {
      let doc = docs.find((d) => matchesFilter(d, filter));
      if (!doc && opts.upsert) {
        doc = { ...filter };
        docs.push(doc);
      }
      if (!doc) return null;
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          doc[k] = Number(doc[k] || 0) + v;
        }
      }
      return { ...doc };
    },
  };
}

test('MongoDB store works seamlessly with Express API server lifecycle', async (t) => {
  const store = await createMongoStore({
    collections: {
      rooms: createMemoryMongoCollection([['code'], ['id']]),
      participants: createMemoryMongoCollection([['id'], ['token'], ['roomId', 'nameLower']]),
      exclusions: createMemoryMongoCollection([['id'], ['roomId', 'giverId', 'excludedId']]),
      counters: createMemoryMongoCollection([['_id']]),
    },
  });

  const { server } = createAppServer({ store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.storage, 'mongodb');

  const createdRes = await fetch(`${baseUrl}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Mongo Santa', hostName: 'Alice', pin: '1111' }),
  });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();

  const bobRes = await fetch(`${baseUrl}/api/rooms/${created.code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bob', pin: '2222' }),
  });
  assert.equal(bobRes.status, 201);
  const bob = await bobRes.json();

  // Case-insensitive duplicate blocked cleanly with 409
  const dupRes = await fetch(`${baseUrl}/api/rooms/${created.code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'BOB' }),
  });
  assert.equal(dupRes.status, 409);

  // Add mutual exclusion, delete participant -> cascades cleanly, add Carol, draw & reveal
  const aliceId = bob.snapshot.participants.find((p) => p.name === 'Alice').id;
  const bobId = bob.snapshot.participants.find((p) => p.name === 'Bob').id;
  assert.equal(Number.isInteger(aliceId), true);
  assert.equal(Number.isInteger(bobId), true);

  const exRes = await fetch(`${baseUrl}/api/rooms/${created.code}/exclusions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Host-Token': created.hostToken },
    body: JSON.stringify({ giverId: aliceId, excludedId: bobId, bidirectional: true }),
  });
  assert.equal(exRes.status, 201);
  assert.equal((await exRes.json()).snapshot.exclusions.length, 2);

  // Removing Bob also removes exclusions referencing Bob
  const delBob = await fetch(`${baseUrl}/api/rooms/${created.code}/participants/${bobId}`, {
    method: 'DELETE',
    headers: { 'X-Host-Token': created.hostToken },
  });
  assert.equal(delBob.status, 200);
  const afterDel = await delBob.json();
  assert.equal(afterDel.snapshot.exclusions.length, 0);

  // Re-add Bob and draw names
  const bob2 = await (
    await fetch(`${baseUrl}/api/rooms/${created.code}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bob', pin: '2222' }),
    })
  ).json();

  const drawRes = await fetch(`${baseUrl}/api/rooms/${created.code}/draw`, {
    method: 'POST',
    headers: { 'X-Host-Token': created.hostToken },
  });
  assert.equal(drawRes.status, 200);

  const aliceReveal = await (
    await fetch(`${baseUrl}/api/rooms/${created.code}/reveal`, {
      headers: { 'X-Player-Token': created.playerToken },
    })
  ).json();
  assert.equal(aliceReveal.match.name, 'Bob');

  const bobReveal = await (
    await fetch(`${baseUrl}/api/rooms/${created.code}/reveal`, {
      headers: { 'X-Player-Token': bob2.playerToken },
    })
  ).json();
  assert.equal(bobReveal.match.name, 'Alice');
});

test('health endpoint reports diagnostic 503 when MONGODB_URI is missing on Vercel', async (t) => {
  const prevVercel = process.env.VERCEL;
  const prevUri = process.env.MONGODB_URI;
  process.env.VERCEL = '1';
  delete process.env.MONGODB_URI;
  t.after(() => {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevUri;
  });

  const { server } = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.hasMongoUri, false);
  assert.equal(body.errorCode, 'MISSING_MONGODB_URI');
});
