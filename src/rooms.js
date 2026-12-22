import crypto from 'node:crypto';
import { findSecretSantaAssignments } from './matcher.js';

const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const VALID_GIFT_STATUSES = new Set(['pending', 'shopping', 'wrapped']);

export class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function generateToken() {
  return crypto.randomBytes(18).toString('base64url');
}

async function generateRoomCode(store) {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!(await store.roomCodeExists(code))) return code;
  }
  throw new HttpError(500, 'Could not generate a unique room code. Please try again.');
}

function normalizeText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function normalizeCode(code) {
  return normalizeText(code, 16).toUpperCase();
}

function hashPin(pin) {
  const clean = normalizeText(pin, 12);
  if (!clean) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPin(pin, storedHash) {
  if (!storedHash) return false;
  const clean = normalizeText(pin, 12);
  if (!clean) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(clean, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function isUniqueConstraintError(err) {
  return (
    err?.code === 11000 ||
    err?.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    /UNIQUE constraint failed|E11000 duplicate key/i.test(err?.message || '')
  );
}

async function getRoomOrThrow(store, code) {
  const normalized = normalizeCode(code);
  if (!normalized) throw new HttpError(400, 'Room code is required.');
  const room = await store.findRoomByCode(normalized);
  if (!room) throw new HttpError(404, `Room "${normalized}" was not found.`);
  return room;
}

function assertHost(room, hostToken) {
  if (!hostToken || hostToken !== room.hostToken) {
    throw new HttpError(403, 'Only the room host can perform this action.');
  }
}

export function createRoomService(store) {
  async function getSnapshot(code, { playerToken = '', hostToken = '' } = {}) {
    const room = await getRoomOrThrow(store, code);
    const [participants, exclusions] = await Promise.all([
      store.listParticipantsByRoom(room.id),
      store.listExclusionsByRoom(room.id),
    ]);

    const isHost = Boolean(hostToken && hostToken === room.hostToken);
    const meRow = playerToken ? participants.find((p) => p.token === playerToken) : null;

    return {
      room: {
        code: room.code,
        title: room.title,
        budget: room.budget,
        eventDate: room.eventDate,
        notes: room.notes,
        status: room.status,
        createdAt: room.createdAt,
        drawnAt: room.drawnAt,
        isHost,
      },
      participants: participants.map((p) => ({
        id: p.id,
        name: p.name,
        wishlist: p.wishlist,
        isHost: Boolean(p.isHost),
        hasPin: Boolean(p.pinHash),
        hasRevealed: Boolean(p.revealedAt),
        revealedAt: p.revealedAt,
        giftStatus: p.giftStatus,
        ...(isHost ? { inviteToken: p.token } : {}),
      })),
      exclusions,
      me: meRow
        ? {
            id: meRow.id,
            name: meRow.name,
            wishlist: meRow.wishlist,
            isHost: Boolean(meRow.isHost),
            hasPin: Boolean(meRow.pinHash),
            hasRevealed: Boolean(meRow.revealedAt),
            giftStatus: meRow.giftStatus,
            token: meRow.token,
          }
        : null,
    };
  }

  async function createRoom(payload = {}) {
    const title = normalizeText(payload.title, 60) || 'Secret Santa Exchange';
    const hostName = normalizeText(payload.hostName, 40);
    if (!hostName) throw new HttpError(400, 'Please enter your name to host the room.');

    const budget = normalizeText(payload.budget, 40);
    const eventDate = normalizeText(payload.eventDate, 40);
    const notes = normalizeText(payload.notes, 280);
    const wishlist = normalizeText(payload.wishlist, 240);
    const pinHash = hashPin(payload.pin);

    const createdAt = nowIso();
    const hostToken = generateToken();
    const playerToken = generateToken();
    const roomCode = await generateRoomCode(store);

    await store.createRoomWithHost(
      {
        code: roomCode,
        title,
        budget,
        eventDate,
        notes,
        hostToken,
        createdAt,
      },
      {
        name: hostName,
        wishlist,
        pinHash,
        token: playerToken,
        createdAt,
      }
    );

    return {
      code: roomCode,
      hostToken,
      playerToken,
      snapshot: await getSnapshot(roomCode, { playerToken, hostToken }),
    };
  }

  async function updateRoom(code, hostToken, payload = {}, playerToken = '') {
    const room = await getRoomOrThrow(store, code);
    assertHost(room, hostToken);

    const title = payload.title !== undefined ? normalizeText(payload.title, 60) : room.title;
    if (!title) throw new HttpError(400, 'Room title cannot be empty.');
    const budget = payload.budget !== undefined ? normalizeText(payload.budget, 40) : room.budget;
    const eventDate = payload.eventDate !== undefined ? normalizeText(payload.eventDate, 40) : room.eventDate;
    const notes = payload.notes !== undefined ? normalizeText(payload.notes, 280) : room.notes;

    await store.updateRoom(room.id, { title, budget, eventDate, notes });
    return await getSnapshot(room.code, { hostToken, playerToken });
  }

  async function insertParticipant(room, { name, wishlist = '', pin = '' }) {
    const cleanName = normalizeText(name, 40);
    if (!cleanName) throw new HttpError(400, 'Participant name is required.');

    const existing = await store.findParticipantByName(room.id, cleanName);
    if (existing) {
      throw new HttpError(409, `"${cleanName}" is already in this room. Use your PIN or personal link to rejoin.`);
    }

    const token = generateToken();
    const pinHash = hashPin(pin);
    const cleanWishlist = normalizeText(wishlist, 240);
    const createdAt = nowIso();

    try {
      const inserted = await store.insertParticipant({
        roomId: room.id,
        name: cleanName,
        wishlist: cleanWishlist,
        pinHash,
        token,
        createdAt,
      });
      return { id: inserted.id, token: inserted.token };
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new HttpError(409, `"${cleanName}" is already in this room. Use your PIN or personal link to rejoin.`);
      }
      throw err;
    }
  }

  async function joinRoom(code, payload = {}) {
    const room = await getRoomOrThrow(store, code);
    if (room.status !== 'lobby') {
      throw new HttpError(409, 'Names have already been drawn! Use your personal link or Name + PIN to rejoin.');
    }

    const { token } = await insertParticipant(room, payload);
    return {
      playerToken: token,
      snapshot: await getSnapshot(room.code, { playerToken: token }),
    };
  }

  async function rejoinRoom(code, payload = {}) {
    const room = await getRoomOrThrow(store, code);
    const cleanName = normalizeText(payload.name, 40);
    const pin = normalizeText(payload.pin, 12);
    if (!cleanName || !pin) {
      throw new HttpError(400, 'Enter both your name and your Secret PIN to rejoin.');
    }

    const participant = await store.findParticipantByName(room.id, cleanName);
    if (!participant) {
      throw new HttpError(404, `No participant named "${cleanName}" in room ${room.code}.`);
    }
    if (!participant.pinHash) {
      throw new HttpError(403, 'This player did not set a PIN. Ask the host for your personal invite link.');
    }
    if (!verifyPin(pin, participant.pinHash)) {
      throw new HttpError(403, 'Incorrect PIN for that participant.');
    }

    return {
      playerToken: participant.token,
      hostToken: participant.isHost ? room.hostToken : undefined,
      snapshot: await getSnapshot(room.code, {
        playerToken: participant.token,
        hostToken: participant.isHost ? room.hostToken : '',
      }),
    };
  }

  async function addParticipantByHost(code, hostToken, payload = {}, playerToken = '') {
    const room = await getRoomOrThrow(store, code);
    assertHost(room, hostToken);
    if (room.status !== 'lobby') {
      throw new HttpError(409, 'Reset the draw first before adding new participants.');
    }

    const { id, token } = await insertParticipant(room, payload);
    return {
      addedParticipantId: id,
      inviteToken: token,
      snapshot: await getSnapshot(room.code, { hostToken, playerToken }),
    };
  }

  async function removeParticipantByHost(code, hostToken, participantId, playerToken = '') {
    const room = await getRoomOrThrow(store, code);
    assertHost(room, hostToken);
    if (room.status !== 'lobby') {
      throw new HttpError(409, 'Reset the draw first before removing participants.');
    }

    const target = await store.findParticipantById(room.id, participantId);
    if (!target) throw new HttpError(404, 'Participant not found in this room.');
    if (target.isHost) throw new HttpError(400, 'The room host cannot be removed.');

    await store.deleteParticipant(room.id, participantId);
    return await getSnapshot(room.code, { hostToken, playerToken });
  }

  async function updateMe(code, playerToken, payload = {}, hostToken = '') {
    const room = await getRoomOrThrow(store, code);
    const me = await store.findParticipantByToken(room.id, playerToken);
    if (!me) throw new HttpError(401, 'Valid participant token required.');

    let nextName = me.name;
    if (payload.name !== undefined) {
      if (room.status !== 'lobby') {
        throw new HttpError(409, 'Names are locked once the draw has happened.');
      }
      const cleanName = normalizeText(payload.name, 40);
      if (!cleanName) throw new HttpError(400, 'Name cannot be empty.');
      const dup = await store.findOtherParticipantByName(room.id, cleanName, me.id);
      if (dup) throw new HttpError(409, `"${cleanName}" is already taken in this room.`);
      nextName = cleanName;
    }

    const nextWishlist = payload.wishlist !== undefined ? normalizeText(payload.wishlist, 240) : me.wishlist;
    const nextPinHash = payload.pin ? hashPin(payload.pin) : me.pinHash;

    await store.updateParticipant(room.id, me.id, {
      name: nextName,
      wishlist: nextWishlist,
      pinHash: nextPinHash,
    });

    return await getSnapshot(room.code, { playerToken, hostToken });
  }

  async function updateMyGiftStatus(code, playerToken, status, hostToken = '') {
    const room = await getRoomOrThrow(store, code);
    if (room.status !== 'drawn') {
      throw new HttpError(409, 'Gift progress can be updated after names are drawn.');
    }
    const me = await store.findParticipantByToken(room.id, playerToken);
    if (!me) throw new HttpError(401, 'Valid participant token required.');
    if (!VALID_GIFT_STATUSES.has(status)) {
      throw new HttpError(400, 'Invalid gift status. Use pending, shopping, or wrapped.');
    }

    await store.updateParticipantGiftStatus(room.id, me.id, status);
    return await getSnapshot(room.code, { playerToken, hostToken });
  }

  async function addExclusion(code, hostToken, payload = {}, playerToken = '') {
    const room = await getRoomOrThrow(store, code);
    assertHost(room, hostToken);
    if (room.status !== 'lobby') {
      throw new HttpError(409, 'Reset the draw before changing exclusions.');
    }

    const giverId = Number(payload.giverId);
    const excludedId = Number(payload.excludedId);
    const bidirectional = payload.bidirectional !== false;

    if (!Number.isInteger(giverId) || !Number.isInteger(excludedId) || giverId === excludedId) {
      throw new HttpError(400, 'Choose two different participants for an exclusion rule.');
    }

    const count = await store.countParticipantsByIds(room.id, [giverId, excludedId]);
    if (count !== 2) {
      throw new HttpError(404, 'Both participants must belong to this room.');
    }

    const pairs = [{ giverId, excludedId }];
    if (bidirectional) pairs.push({ giverId: excludedId, excludedId: giverId });
    await store.addExclusions(room.id, pairs);

    return await getSnapshot(room.code, { hostToken, playerToken });
  }

  async function removeExclusion(code, hostToken, exclusionId, playerToken = '') {
    const room = await getRoomOrThrow(store, code);
    assertHost(room, hostToken);
    if (room.status !== 'lobby') {
      throw new HttpError(409, 'Reset the draw before changing exclusions.');
    }

    const deleted = await store.deleteExclusion(room.id, exclusionId);
    if (deleted === 0) throw new HttpError(404, 'Exclusion rule not found.');

    return await getSnapshot(room.code, { hostToken, playerToken });
  }

  async function drawNames(code, hostToken, playerToken = '') {
    const room = await getRoomOrThrow(store, code);
    assertHost(room, hostToken);
    if (room.status === 'drawn') {
      throw new HttpError(409, 'Names have already been drawn! Reset first if you want a re-draw.');
    }

    const [participants, exclusions] = await Promise.all([
      store.listParticipantsByRoom(room.id),
      store.listExclusionsByRoom(room.id),
    ]);

    const assignments = findSecretSantaAssignments(
      participants.map((p) => p.id),
      exclusions
    );

    const drawnAt = nowIso();
    await store.saveAssignmentsAndMarkDrawn(room.id, assignments, drawnAt);

    return await getSnapshot(room.code, { hostToken, playerToken });
  }

  async function resetRoom(code, hostToken, playerToken = '') {
    const room = await getRoomOrThrow(store, code);
    assertHost(room, hostToken);

    await store.resetRoomAssignments(room.id);
    return await getSnapshot(room.code, { hostToken, playerToken });
  }

  async function revealMatch(code, playerToken) {
    const room = await getRoomOrThrow(store, code);
    if (room.status !== 'drawn') {
      throw new HttpError(409, 'The host has not drawn names yet.');
    }

    const me = await store.findParticipantByToken(room.id, playerToken);
    if (!me) throw new HttpError(401, 'Valid participant token is required to reveal your match.');
    if (!me.assignedToId) {
      throw new HttpError(500, 'No Secret Santa assignment found for this participant.');
    }

    const target = await store.findParticipantById(room.id, me.assignedToId);
    if (!target) throw new HttpError(500, 'Assigned recipient record missing.');

    let firstReveal = false;
    let revealedAt = me.revealedAt;
    if (!revealedAt) {
      revealedAt = nowIso();
      firstReveal = true;
      await store.markParticipantRevealedIfNeeded(me.id, revealedAt);
    }

    return {
      firstReveal,
      me: {
        id: me.id,
        name: me.name,
        wishlist: me.wishlist,
        giftStatus: me.giftStatus,
        revealedAt,
      },
      match: {
        id: target.id,
        name: target.name,
        wishlist: target.wishlist,
      },
      room: {
        code: room.code,
        title: room.title,
        budget: room.budget,
        eventDate: room.eventDate,
        notes: room.notes,
        drawnAt: room.drawnAt,
      },
    };
  }

  return {
    getSnapshot,
    createRoom,
    updateRoom,
    joinRoom,
    rejoinRoom,
    addParticipantByHost,
    removeParticipantByHost,
    updateMe,
    updateMyGiftStatus,
    addExclusion,
    removeExclusion,
    drawNames,
    resetRoom,
    revealMatch,
  };
}
