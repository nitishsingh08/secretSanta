import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDataStore, loadLocalEnv } from './db.js';
import { createRoomService, HttpError } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  loadLocalEnv();
}

function getHeader(req, name) {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value || '';
}

function sendNoStoreJson(res, statusCode, data) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(statusCode).json(data);
}

function describeStartupError(err) {
  const code = err?.code ?? null;
  const name = err?.name || 'Error';
  const rawMsg = String(err?.message || '');
  // Scrub any URI/credentials just in case a driver message includes host/userinfo
  const safeMsg = rawMsg.replace(/mongodb(\+srv)?:\/\/[^\s]+/gi, '[redacted-uri]');

  let hint = 'Check Vercel Runtime Logs for full stack trace.';
  if (code === 'MISSING_MONGODB_URI' || code === 'EROFS') {
    hint = 'MONGODB_URI is missing in Vercel Environment Variables (Production) or needs a Redeploy.';
  } else if (name === 'MongoParseError') {
    hint = 'MONGODB_URI format is invalid (must start with mongodb+srv:// with no placeholder or extra text).';
  } else if (code === 8000 || /bad auth|authentication failed/i.test(safeMsg)) {
    hint = 'MongoDB authentication failed — check the username and password in MONGODB_URI (replace <db_password>).';
  } else if (name === 'MongoServerSelectionError' || /ENOTFOUND|ETIMEDOUT|ECONNREFUSED/i.test(safeMsg)) {
    hint = 'Cannot reach MongoDB Atlas cluster — check cluster host and Atlas Network Access (0.0.0.0/0 Active).';
  }

  return {
    ok: false,
    hasMongoUri: Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim()),
    vercelEnv: process.env.VERCEL_ENV || null,
    nodeVersion: process.version,
    errorName: name,
    errorCode: code,
    hint,
  };
}

/**
 * Build the Express app + Node HTTP server wrapper (`server` kept for test harnesses & local `listen`).
 * Storage initialization (`MongoDB` when `MONGODB_URI` is set, or `SQLite` fallback/in-memory)
 * runs lazily once on the first request and is shared cleanly across Fluid Compute invocations.
 */
export function createAppServer({
  dbPath,
  mongoUri,
  mongoDbName,
  store: injectedStore = null,
  publicDir = DEFAULT_PUBLIC_DIR,
} = {}) {
  const resolvedPublicDir = path.resolve(publicDir);
  const app = express();
  app.disable('x-powered-by');

  let store = injectedStore;
  let service = injectedStore ? createRoomService(injectedStore) : null;
  let initPromise = null;

  async function ensureService() {
    if (service) return { store, service };
    if (!initPromise) {
      initPromise = (async () => {
        const nextStore = await createDataStore({ dbPath, mongoUri, mongoDbName });
        store = nextStore;
        service = createRoomService(nextStore);
        return { store, service };
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    return await initPromise;
  }

  // Room SSE listeners for local / single-instance instant push
  const sseRooms = new Map();

  async function broadcastRoomUpdate(roomCode, reason = 'updated') {
    const code = roomCode.toUpperCase();
    const clients = sseRooms.get(code);
    if (!clients || clients.size === 0) return;

    const { service: svc } = await ensureService();
    for (const client of clients) {
      try {
        const snapshot = await svc.getSnapshot(code, {
          playerToken: client.playerToken,
          hostToken: client.hostToken,
        });
        client.res.write(
          `event: room-update\ndata: ${JSON.stringify({ reason, snapshot })}\n\n`
        );
      } catch {
        clients.delete(client);
      }
    }
  }

  const keepaliveTimer = setInterval(() => {
    for (const clients of sseRooms.values()) {
      for (const client of clients) {
        try {
          client.res.write(': keepalive\n\n');
        } catch {
          clients.delete(client);
        }
      }
    }
  }, 25000);
  keepaliveTimer.unref();

  app.use('/api', express.json({ limit: '64kb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      const { store: activeStore } = await ensureService();
      sendNoStoreJson(res, 200, {
        ok: true,
        storage: activeStore.kind,
        time: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[health check error]', err);
      sendNoStoreJson(res, 503, describeStartupError(err));
    }
  });

  app.post('/api/rooms', async (req, res) => {
    const { service: svc } = await ensureService();
    const created = await svc.createRoom(req.body ?? {});
    sendNoStoreJson(res, 201, created);
  });

  app.get('/api/rooms/:code/events', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const queryPlayer = typeof req.query.playerToken === 'string' ? req.query.playerToken : '';
    const queryHost = typeof req.query.hostToken === 'string' ? req.query.hostToken : '';

    const { service: svc } = await ensureService();
    const initialSnapshot = await svc.getSnapshot(code, {
      playerToken: queryPlayer,
      hostToken: queryHost,
    });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const entry = { res, playerToken: queryPlayer, hostToken: queryHost };
    if (!sseRooms.has(code)) sseRooms.set(code, new Set());
    sseRooms.get(code).add(entry);

    res.write(
      `event: room-update\ndata: ${JSON.stringify({ reason: 'connected', snapshot: initialSnapshot })}\n\n`
    );

    req.on('close', () => {
      const set = sseRooms.get(code);
      if (set) {
        set.delete(entry);
        if (set.size === 0) sseRooms.delete(code);
      }
    });
  });

  app.get('/api/rooms/:code', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const snapshot = await svc.getSnapshot(code, {
      playerToken: getHeader(req, 'x-player-token'),
      hostToken: getHeader(req, 'x-host-token'),
    });
    sendNoStoreJson(res, 200, snapshot);
  });

  app.patch('/api/rooms/:code', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const snapshot = await svc.updateRoom(
      code,
      getHeader(req, 'x-host-token'),
      req.body ?? {},
      getHeader(req, 'x-player-token')
    );
    await broadcastRoomUpdate(code, 'room-settings');
    sendNoStoreJson(res, 200, { snapshot });
  });

  app.post('/api/rooms/:code/join', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const joined = await svc.joinRoom(code, req.body ?? {});
    await broadcastRoomUpdate(code, 'player-joined');
    sendNoStoreJson(res, 201, joined);
  });

  app.post('/api/rooms/:code/rejoin', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const rejoined = await svc.rejoinRoom(code, req.body ?? {});
    sendNoStoreJson(res, 200, rejoined);
  });

  app.post('/api/rooms/:code/participants', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const added = await svc.addParticipantByHost(
      code,
      getHeader(req, 'x-host-token'),
      req.body ?? {},
      getHeader(req, 'x-player-token')
    );
    await broadcastRoomUpdate(code, 'player-added');
    sendNoStoreJson(res, 201, added);
  });

  app.delete('/api/rooms/:code/participants/:participantId', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const participantId = Number(req.params.participantId);
    if (!Number.isInteger(participantId)) {
      throw new HttpError(404, 'API endpoint not found.');
    }
    const { service: svc } = await ensureService();
    const snapshot = await svc.removeParticipantByHost(
      code,
      getHeader(req, 'x-host-token'),
      participantId,
      getHeader(req, 'x-player-token')
    );
    await broadcastRoomUpdate(code, 'player-removed');
    sendNoStoreJson(res, 200, { snapshot });
  });

  app.patch('/api/rooms/:code/me', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const snapshot = await svc.updateMe(
      code,
      getHeader(req, 'x-player-token'),
      req.body ?? {},
      getHeader(req, 'x-host-token')
    );
    await broadcastRoomUpdate(code, 'player-updated');
    sendNoStoreJson(res, 200, { snapshot });
  });

  app.patch('/api/rooms/:code/me/status', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const body = req.body ?? {};
    const { service: svc } = await ensureService();
    const snapshot = await svc.updateMyGiftStatus(
      code,
      getHeader(req, 'x-player-token'),
      body.giftStatus,
      getHeader(req, 'x-host-token')
    );
    await broadcastRoomUpdate(code, 'gift-status');
    sendNoStoreJson(res, 200, { snapshot });
  });

  app.post('/api/rooms/:code/exclusions', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const snapshot = await svc.addExclusion(
      code,
      getHeader(req, 'x-host-token'),
      req.body ?? {},
      getHeader(req, 'x-player-token')
    );
    await broadcastRoomUpdate(code, 'exclusion-added');
    sendNoStoreJson(res, 201, { snapshot });
  });

  app.delete('/api/rooms/:code/exclusions/:exclusionId', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const exclusionId = Number(req.params.exclusionId);
    if (!Number.isInteger(exclusionId)) {
      throw new HttpError(404, 'API endpoint not found.');
    }
    const { service: svc } = await ensureService();
    const snapshot = await svc.removeExclusion(
      code,
      getHeader(req, 'x-host-token'),
      exclusionId,
      getHeader(req, 'x-player-token')
    );
    await broadcastRoomUpdate(code, 'exclusion-removed');
    sendNoStoreJson(res, 200, { snapshot });
  });

  app.post('/api/rooms/:code/draw', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const snapshot = await svc.drawNames(
      code,
      getHeader(req, 'x-host-token'),
      getHeader(req, 'x-player-token')
    );
    await broadcastRoomUpdate(code, 'drawn');
    sendNoStoreJson(res, 200, { snapshot });
  });

  app.post('/api/rooms/:code/reset', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const snapshot = await svc.resetRoom(
      code,
      getHeader(req, 'x-host-token'),
      getHeader(req, 'x-player-token')
    );
    await broadcastRoomUpdate(code, 'reset');
    sendNoStoreJson(res, 200, { snapshot });
  });

  app.get('/api/rooms/:code/reveal', async (req, res) => {
    const code = decodeURIComponent(req.params.code).toUpperCase();
    const { service: svc } = await ensureService();
    const reveal = await svc.revealMatch(code, getHeader(req, 'x-player-token'));
    if (reveal.firstReveal) {
      await broadcastRoomUpdate(code, 'revealed');
    }
    sendNoStoreJson(res, 200, reveal);
  });

  app.use('/api', (_req, _res, next) => {
    next(new HttpError(404, 'API endpoint not found.'));
  });

  app.use('/api', (err, _req, res, _next) => {
    let status = err?.statusCode || err?.status || 500;
    let message = status >= 500 ? 'Internal server error.' : err.message;
    if (err?.type === 'entity.too.large') {
      status = 413;
      message = 'Request payload too large.';
    } else if (err instanceof SyntaxError && status === 400) {
      message = 'Invalid JSON payload.';
    }
    if (status >= 500) {
      console.error('[api error]', err);
    }
    if (!res.headersSent) {
      sendNoStoreJson(res, status, { error: message });
    }
  });

  // Static serving for local development & tests (Vercel serves `public/**` via CDN)
  app.use(express.static(resolvedPublicDir, { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

  app.use((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(405).send('Method Not Allowed');
    }
    if (!path.extname(req.path)) {
      return res.sendFile(path.join(resolvedPublicDir, 'index.html'));
    }
    return res.status(404).send('Not Found');
  });

  const server = http.createServer(app);
  server.on('close', () => {
    clearInterval(keepaliveTimer);
    for (const clients of sseRooms.values()) {
      for (const client of clients) {
        try {
          client.res.end();
        } catch {
          // ignore
        }
      }
    }
    sseRooms.clear();
    if (store && typeof store.close === 'function') {
      store.close().catch(() => {});
    }
  });

  return { app, server };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
const isTestRun =
  process.env.NODE_ENV === 'test' ||
  Boolean(process.env.NODE_TEST_CONTEXT) ||
  process.execArgv.some((arg) => arg === '--test' || arg.startsWith('--test-')) ||
  process.argv.some((arg) => arg.endsWith('.test.js'));

const defaultInstance = !isTestRun ? createAppServer() : null;

if (isMain && !process.env.VERCEL && defaultInstance) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  defaultInstance.server.listen(port, host, () => {
    console.log(`Glass Snow Secret Santa listening on http://localhost:${port}`);
  });
}

export default defaultInstance ? defaultInstance.app : null;
