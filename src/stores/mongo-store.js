const globalClients = (globalThis.__secretSantaMongoClients ??= new Map());

function extractDbNameFromUri(uri, fallback = 'secret_santa') {
  try {
    const cleaned = uri.replace(/^mongodb(\+srv)?:\/\/[^/]*\/?/, '');
    const dbPart = cleaned.split('?')[0].trim();
    return dbPart || fallback;
  } catch {
    return fallback;
  }
}

async function getSharedMongoClient(uri) {
  let entry = globalClients.get(uri);
  if (!entry) {
    const { MongoClient } = await import('mongodb');
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
    });
    const connectPromise = client.connect().catch((err) => {
      globalClients.delete(uri);
      throw err;
    });
    entry = { client, connectPromise };
    globalClients.set(uri, entry);
  }
  await entry.connectPromise;
  return entry.client;
}

/**
 * Create an async store adapter backed by MongoDB collections (`rooms`, `participants`,
 * `exclusions`, `counters`), preserving numeric sequential IDs and connection pooling
 * across warm Vercel Fluid Compute / Node instances.
 *
 * Accepts an optional `collections` object for deterministic offline unit testing.
 */
export async function createMongoStore({
  uri = process.env.MONGODB_URI,
  dbName = process.env.MONGODB_DB,
  collections: injectedCollections = null,
} = {}) {
  let client = null;
  let ownsClient = false;
  let collections = injectedCollections;

  async function ensureCollections() {
    if (collections) return collections;
    if (!uri) {
      throw new Error('MONGODB_URI is required when using the MongoDB store.');
    }
    client = await getSharedMongoClient(uri);
    const resolvedDbName = dbName || extractDbNameFromUri(uri, 'secret_santa');
    const database = client.db(resolvedDbName);
    collections = {
      rooms: database.collection('rooms'),
      participants: database.collection('participants'),
      exclusions: database.collection('exclusions'),
      counters: database.collection('counters'),
    };
    return collections;
  }

  let initPromise = null;

  async function init() {
    if (!initPromise) {
      initPromise = (async () => {
        const cols = await ensureCollections();
        if (typeof cols.rooms.createIndex === 'function') {
          await Promise.all([
            cols.rooms.createIndex({ code: 1 }, { unique: true }),
            cols.rooms.createIndex({ id: 1 }, { unique: true }),
            cols.participants.createIndex({ id: 1 }, { unique: true }),
            cols.participants.createIndex({ token: 1 }, { unique: true }),
            cols.participants.createIndex({ roomId: 1, nameLower: 1 }, { unique: true }),
            cols.exclusions.createIndex({ id: 1 }, { unique: true }),
            cols.exclusions.createIndex({ roomId: 1, giverId: 1, excludedId: 1 }, { unique: true }),
          ]);
        }
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    await initPromise;
  }

  async function nextSeq(name) {
    const { counters } = await ensureCollections();
    const res = await counters.findOneAndUpdate(
      { _id: name },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    return Number(res?.seq ?? res?.value?.seq);
  }

  return {
    kind: 'mongodb',

    init,

    async close() {
      // Shared global MongoClient stays warm across Fluid Compute invocations;
      // close only if a dedicated standalone client was explicitly created.
      if (ownsClient && client) {
        await client.close();
      }
    },

    async roomCodeExists(code) {
      await init();
      const { rooms } = await ensureCollections();
      const doc = await rooms.findOne({ code }, { projection: { _id: 1 } });
      return Boolean(doc);
    },

    async findRoomByCode(code) {
      await init();
      const { rooms } = await ensureCollections();
      return await rooms.findOne({ code }, { projection: { _id: 0 } });
    },

    async createRoomWithHost(roomInput, hostInput) {
      await init();
      const { rooms, participants } = await ensureCollections();
      const roomId = await nextSeq('room_id');
      const hostId = await nextSeq('participant_id');

      const roomDoc = { ...roomInput, id: roomId, status: 'lobby', drawnAt: null };
      const hostDoc = {
        ...hostInput,
        id: hostId,
        roomId,
        nameLower: hostInput.name.toLowerCase(),
        isHost: true,
        assignedToId: null,
        revealedAt: null,
        giftStatus: 'pending',
      };

      await rooms.insertOne(roomDoc);
      try {
        await participants.insertOne(hostDoc);
      } catch (err) {
        await rooms.deleteOne({ id: roomId }).catch(() => {});
        throw err;
      }

      return { room: roomDoc, host: hostDoc };
    },

    async updateRoom(roomId, { title, budget, eventDate, notes }) {
      await init();
      const { rooms } = await ensureCollections();
      await rooms.updateOne({ id: roomId }, { $set: { title, budget, eventDate, notes } });
    },

    async listParticipantsByRoom(roomId) {
      await init();
      const { participants } = await ensureCollections();
      return await participants
        .find({ roomId }, { projection: { _id: 0, nameLower: 0 } })
        .sort({ isHost: -1, id: 1 })
        .toArray();
    },

    async findParticipantById(roomId, participantId) {
      await init();
      const { participants } = await ensureCollections();
      return await participants.findOne({ roomId, id: participantId }, { projection: { _id: 0, nameLower: 0 } });
    },

    async findParticipantByToken(roomId, token) {
      if (!token) return null;
      await init();
      const { participants } = await ensureCollections();
      return await participants.findOne({ roomId, token }, { projection: { _id: 0, nameLower: 0 } });
    },

    async findParticipantByName(roomId, name) {
      await init();
      const { participants } = await ensureCollections();
      return await participants.findOne(
        { roomId, nameLower: name.toLowerCase() },
        { projection: { _id: 0, nameLower: 0 } }
      );
    },

    async findOtherParticipantByName(roomId, name, excludeId) {
      await init();
      const { participants } = await ensureCollections();
      return await participants.findOne(
        { roomId, nameLower: name.toLowerCase(), id: { $ne: excludeId } },
        { projection: { _id: 0, nameLower: 0 } }
      );
    },

    async insertParticipant({ roomId, name, wishlist, pinHash, token, createdAt }) {
      await init();
      const { participants } = await ensureCollections();
      const id = await nextSeq('participant_id');
      const doc = {
        id,
        roomId,
        name,
        nameLower: name.toLowerCase(),
        wishlist,
        pinHash,
        token,
        isHost: false,
        assignedToId: null,
        revealedAt: null,
        giftStatus: 'pending',
        createdAt,
      };
      await participants.insertOne(doc);
      const { nameLower: _ignored, _id: _mongoId, ...clean } = doc;
      return clean;
    },

    async deleteParticipant(roomId, participantId) {
      await init();
      const { participants, exclusions } = await ensureCollections();
      await participants.deleteOne({ roomId, id: participantId });
      await exclusions.deleteMany({
        roomId,
        $or: [{ giverId: participantId }, { excludedId: participantId }],
      });
    },

    async updateParticipant(roomId, participantId, { name, wishlist, pinHash }) {
      await init();
      const { participants } = await ensureCollections();
      await participants.updateOne(
        { roomId, id: participantId },
        { $set: { name, nameLower: name.toLowerCase(), wishlist, pinHash } }
      );
    },

    async updateParticipantGiftStatus(roomId, participantId, giftStatus) {
      await init();
      const { participants } = await ensureCollections();
      await participants.updateOne({ roomId, id: participantId }, { $set: { giftStatus } });
    },

    async markParticipantRevealedIfNeeded(participantId, revealedAt) {
      await init();
      const { participants } = await ensureCollections();
      await participants.updateOne({ id: participantId }, { $set: { revealedAt } });
    },

    async listExclusionsByRoom(roomId) {
      await init();
      const { exclusions, participants } = await ensureCollections();
      const [exRows, pRows] = await Promise.all([
        exclusions.find({ roomId }, { projection: { _id: 0 } }).sort({ id: 1 }).toArray(),
        participants.find({ roomId }, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      ]);
      const nameById = new Map(pRows.map((p) => [p.id, p.name]));
      return exRows
        .filter((e) => nameById.has(e.giverId) && nameById.has(e.excludedId))
        .map((e) => ({
          id: e.id,
          giverId: e.giverId,
          excludedId: e.excludedId,
          giverName: nameById.get(e.giverId),
          excludedName: nameById.get(e.excludedId),
        }));
    },

    async countParticipantsByIds(roomId, ids) {
      await init();
      const { participants } = await ensureCollections();
      return await participants.countDocuments({ roomId, id: { $in: ids } });
    },

    async addExclusions(roomId, pairs) {
      await init();
      const { exclusions } = await ensureCollections();
      for (const pair of pairs) {
        const existing = await exclusions.findOne(
          { roomId, giverId: pair.giverId, excludedId: pair.excludedId },
          { projection: { _id: 1 } }
        );
        if (existing) continue;
        const id = await nextSeq('exclusion_id');
        try {
          await exclusions.insertOne({
            id,
            roomId,
            giverId: pair.giverId,
            excludedId: pair.excludedId,
          });
        } catch (err) {
          if (err?.code !== 11000) throw err;
        }
      }
    },

    async deleteExclusion(roomId, exclusionId) {
      await init();
      const { exclusions } = await ensureCollections();
      const res = await exclusions.deleteOne({ roomId, id: exclusionId });
      return Number(res.deletedCount || 0);
    },

    async saveAssignmentsAndMarkDrawn(roomId, assignmentsMap, drawnAt) {
      await init();
      const { participants, rooms } = await ensureCollections();
      const ops = Array.from(assignmentsMap.entries()).map(([giverId, receiverId]) => ({
        updateOne: {
          filter: { roomId, id: giverId },
          update: { $set: { assignedToId: receiverId, revealedAt: null, giftStatus: 'pending' } },
        },
      }));
      if (ops.length > 0) {
        await participants.bulkWrite(ops);
      }
      await rooms.updateOne({ id: roomId }, { $set: { status: 'drawn', drawnAt } });
    },

    async resetRoomAssignments(roomId) {
      await init();
      const { participants, rooms } = await ensureCollections();
      await participants.updateMany(
        { roomId },
        { $set: { assignedToId: null, revealedAt: null, giftStatus: 'pending' } }
      );
      await rooms.updateOne({ id: roomId }, { $set: { status: 'lobby', drawnAt: null } });
    },
  };
}
