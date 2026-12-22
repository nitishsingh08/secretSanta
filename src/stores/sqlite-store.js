import fs from 'node:fs';
import path from 'node:path';

/**
 * Initialize a synchronous SQLite database using Node's built-in `node:sqlite`.
 * Lazy-imported so MongoDB/serverless runtimes never load `node:sqlite` unless needed.
 */
export async function createSqliteDatabase(
  dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'secret-santa.db')
) {
  const { DatabaseSync } = await import('node:sqlite');

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');

  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      budget TEXT NOT NULL DEFAULT '',
      event_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      host_token TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'lobby',
      created_at TEXT NOT NULL,
      drawn_at TEXT
    );

    CREATE TABLE IF NOT EXISTS participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      wishlist TEXT NOT NULL DEFAULT '',
      pin_hash TEXT NOT NULL DEFAULT '',
      token TEXT UNIQUE NOT NULL,
      is_host INTEGER NOT NULL DEFAULT 0,
      assigned_to_id INTEGER REFERENCES participants(id) ON DELETE SET NULL,
      revealed_at TEXT,
      gift_status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      UNIQUE(room_id, name)
    );

    CREATE TABLE IF NOT EXISTS exclusions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      giver_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      excluded_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      UNIQUE(room_id, giver_id, excluded_id)
    );

    CREATE INDEX IF NOT EXISTS idx_rooms_code ON rooms(code);
    CREATE INDEX IF NOT EXISTS idx_participants_room ON participants(room_id);
    CREATE INDEX IF NOT EXISTS idx_participants_token ON participants(token);
    CREATE INDEX IF NOT EXISTS idx_exclusions_room ON exclusions(room_id);
  `);

  return db;
}

export function runInSqliteTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function mapRoomRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    code: row.code,
    title: row.title,
    budget: row.budget,
    eventDate: row.event_date,
    notes: row.notes,
    hostToken: row.host_token,
    status: row.status,
    createdAt: row.created_at,
    drawnAt: row.drawn_at,
  };
}

function mapParticipantRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    roomId: Number(row.room_id),
    name: row.name,
    wishlist: row.wishlist,
    pinHash: row.pin_hash,
    token: row.token,
    isHost: Boolean(row.is_host),
    assignedToId: row.assigned_to_id !== null && row.assigned_to_id !== undefined ? Number(row.assigned_to_id) : null,
    revealedAt: row.revealed_at,
    giftStatus: row.gift_status,
    createdAt: row.created_at,
  };
}

/**
 * Create an async store adapter backed by SQLite (used for local offline fallback & tests).
 */
export async function createSqliteStore(dbPath) {
  const db = await createSqliteDatabase(dbPath);
  let closed = false;

  return {
    kind: 'sqlite',
    rawDb: db,

    async init() {},

    async close() {
      if (!closed) {
        closed = true;
        db.close();
      }
    },

    async roomCodeExists(code) {
      return Boolean(db.prepare('SELECT id FROM rooms WHERE code = ?').get(code));
    },

    async findRoomByCode(code) {
      return mapRoomRow(db.prepare('SELECT * FROM rooms WHERE code = ?').get(code));
    },

    async createRoomWithHost(roomInput, hostInput) {
      return runInSqliteTransaction(db, () => {
        const roomRes = db
          .prepare(
            `INSERT INTO rooms (code, title, budget, event_date, notes, host_token, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'lobby', ?)`
          )
          .run(
            roomInput.code,
            roomInput.title,
            roomInput.budget,
            roomInput.eventDate,
            roomInput.notes,
            roomInput.hostToken,
            roomInput.createdAt
          );

        const roomId = Number(roomRes.lastInsertRowid);
        const hostRes = db
          .prepare(
            `INSERT INTO participants (room_id, name, wishlist, pin_hash, token, is_host, created_at)
             VALUES (?, ?, ?, ?, ?, 1, ?)`
          )
          .run(roomId, hostInput.name, hostInput.wishlist, hostInput.pinHash, hostInput.token, hostInput.createdAt);

        return {
          room: { ...roomInput, id: roomId, status: 'lobby', drawnAt: null },
          host: {
            ...hostInput,
            id: Number(hostRes.lastInsertRowid),
            roomId,
            isHost: true,
            assignedToId: null,
            revealedAt: null,
            giftStatus: 'pending',
          },
        };
      });
    },

    async updateRoom(roomId, { title, budget, eventDate, notes }) {
      db.prepare('UPDATE rooms SET title = ?, budget = ?, event_date = ?, notes = ? WHERE id = ?').run(
        title,
        budget,
        eventDate,
        notes,
        roomId
      );
    },

    async listParticipantsByRoom(roomId) {
      const rows = db
        .prepare(
          `SELECT * FROM participants
           WHERE room_id = ?
           ORDER BY is_host DESC, id ASC`
        )
        .all(roomId);
      return rows.map(mapParticipantRow);
    },

    async findParticipantById(roomId, participantId) {
      return mapParticipantRow(
        db.prepare('SELECT * FROM participants WHERE room_id = ? AND id = ?').get(roomId, participantId)
      );
    },

    async findParticipantByToken(roomId, token) {
      if (!token) return null;
      return mapParticipantRow(
        db.prepare('SELECT * FROM participants WHERE room_id = ? AND token = ?').get(roomId, token)
      );
    },

    async findParticipantByName(roomId, name) {
      return mapParticipantRow(
        db.prepare('SELECT * FROM participants WHERE room_id = ? AND LOWER(name) = LOWER(?)').get(roomId, name)
      );
    },

    async findOtherParticipantByName(roomId, name, excludeId) {
      return mapParticipantRow(
        db
          .prepare('SELECT * FROM participants WHERE room_id = ? AND LOWER(name) = LOWER(?) AND id != ?')
          .get(roomId, name, excludeId)
      );
    },

    async insertParticipant({ roomId, name, wishlist, pinHash, token, createdAt }) {
      const res = db
        .prepare(
          `INSERT INTO participants (room_id, name, wishlist, pin_hash, token, is_host, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)`
        )
        .run(roomId, name, wishlist, pinHash, token, createdAt);

      return {
        id: Number(res.lastInsertRowid),
        roomId,
        name,
        wishlist,
        pinHash,
        token,
        isHost: false,
        assignedToId: null,
        revealedAt: null,
        giftStatus: 'pending',
        createdAt,
      };
    },

    async deleteParticipant(roomId, participantId) {
      db.prepare('DELETE FROM participants WHERE id = ? AND room_id = ?').run(participantId, roomId);
    },

    async updateParticipant(roomId, participantId, { name, wishlist, pinHash }) {
      db.prepare('UPDATE participants SET name = ?, wishlist = ?, pin_hash = ? WHERE id = ? AND room_id = ?').run(
        name,
        wishlist,
        pinHash,
        participantId,
        roomId
      );
    },

    async updateParticipantGiftStatus(roomId, participantId, giftStatus) {
      db.prepare('UPDATE participants SET gift_status = ? WHERE id = ? AND room_id = ?').run(
        giftStatus,
        participantId,
        roomId
      );
    },

    async markParticipantRevealedIfNeeded(participantId, revealedAt) {
      db.prepare('UPDATE participants SET revealed_at = ? WHERE id = ?').run(revealedAt, participantId);
    },

    async listExclusionsByRoom(roomId) {
      const rows = db
        .prepare(
          `SELECT e.id, e.giver_id AS giverId, e.excluded_id AS excludedId,
                  g.name AS giverName, x.name AS excludedName
           FROM exclusions e
           JOIN participants g ON g.id = e.giver_id
           JOIN participants x ON x.id = e.excluded_id
           WHERE e.room_id = ?
           ORDER BY e.id ASC`
        )
        .all(roomId);
      return rows.map((r) => ({
        id: Number(r.id),
        giverId: Number(r.giverId),
        excludedId: Number(r.excludedId),
        giverName: r.giverName,
        excludedName: r.excludedName,
      }));
    },

    async countParticipantsByIds(roomId, ids) {
      if (!ids || ids.length === 0) return 0;
      const placeholders = ids.map(() => '?').join(', ');
      const row = db
        .prepare(`SELECT COUNT(*) AS count FROM participants WHERE room_id = ? AND id IN (${placeholders})`)
        .get(roomId, ...ids);
      return Number(row?.count || 0);
    },

    async addExclusions(roomId, pairs) {
      runInSqliteTransaction(db, () => {
        const insert = db.prepare(
          'INSERT OR IGNORE INTO exclusions (room_id, giver_id, excluded_id) VALUES (?, ?, ?)'
        );
        for (const pair of pairs) {
          insert.run(roomId, pair.giverId, pair.excludedId);
        }
      });
    },

    async deleteExclusion(roomId, exclusionId) {
      const res = db.prepare('DELETE FROM exclusions WHERE id = ? AND room_id = ?').run(exclusionId, roomId);
      return Number(res.changes || 0);
    },

    async saveAssignmentsAndMarkDrawn(roomId, assignmentsMap, drawnAt) {
      runInSqliteTransaction(db, () => {
        const updateStmt = db.prepare(
          `UPDATE participants
           SET assigned_to_id = ?, revealed_at = NULL, gift_status = 'pending'
           WHERE id = ? AND room_id = ?`
        );
        for (const [giverId, receiverId] of assignmentsMap.entries()) {
          updateStmt.run(receiverId, giverId, roomId);
        }
        db.prepare("UPDATE rooms SET status = 'drawn', drawn_at = ? WHERE id = ?").run(drawnAt, roomId);
      });
    },

    async resetRoomAssignments(roomId) {
      runInSqliteTransaction(db, () => {
        db.prepare(
          `UPDATE participants
           SET assigned_to_id = NULL, revealed_at = NULL, gift_status = 'pending'
           WHERE room_id = ?`
        ).run(roomId);
        db.prepare("UPDATE rooms SET status = 'lobby', drawn_at = NULL WHERE id = ?").run(roomId);
      });
    },
  };
}
