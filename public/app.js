import { createSoundEngine } from './audio.js';
import { initFrozenCard } from './frozen-card.js';
import { initIntroPage } from './intro.js';
import { initReactiveSanta } from './santa.js';
import { initSnowAndConfetti } from './snow.js';
import { initRealisticTrees } from './trees.js';
import { initVaporWindow } from './vapor.js';

const STORAGE_KEY = 'glassSnowRooms_v1';

const snowFx = initSnowAndConfetti();
initVaporWindow();
const frozenCard = initFrozenCard();
const sound = createSoundEngine();
initRealisticTrees({
  onModeChange: () => {
    sound.playPop();
  },
});
const santa = initReactiveSanta({
  onPoke: () => {
    sound.playBell();
  },
});

const mainStage = document.getElementById('main-stage');
const appRoot = document.getElementById('app-root');
const navHomeBtn = document.getElementById('nav-home-btn');
const roomCodePill = document.getElementById('room-code-pill');
const soundToggleBtn = document.getElementById('sound-toggle-btn');
const toastContainer = document.getElementById('toast-container');

const ICON = {
  soundOn: '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.2h2.6l3.4-2.8v9.2L5.1 9.8H2.5z"/><path d="M11.2 5.4a3.6 3.6 0 0 1 0 5.2"/><path d="M13.2 3.5a6.2 6.2 0 0 1 0 9"/></svg>',
  soundOff: '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.2h2.6l3.4-2.8v9.2L5.1 9.8H2.5z"/><path d="M11.4 6l3 4m0-4l-3 4"/></svg>',
  copy: '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.6"/><path d="M10.5 5.5V3.8A1.3 1.3 0 0 0 9.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7"/></svg>',
  link: '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.7 9.3a3.2 3.2 0 0 0 4.5 0l1.9-1.9a3.2 3.2 0 0 0-4.5-4.5l-1 1"/><path d="M9.3 6.7a3.2 3.2 0 0 0-4.5 0L2.9 8.6a3.2 3.2 0 0 0 4.5 4.5l1-1"/></svg>',
  note: '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="2.2" width="10" height="11.6" rx="1.8"/><path d="M5.5 6h5M5.5 8.8h5M5.5 11.4h3"/></svg>',
  sliders: '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 5h11M2.5 11h11"/><circle cx="5.5" cy="5" r="1.5" fill="currentColor"/><circle cx="10.5" cy="11" r="1.5" fill="currentColor"/></svg>',
};

const state = {
  view: 'landing', // 'landing' | 'room'
  landingTab: 'create', // 'create' | 'join'
  showLandingExtras: false,
  joinSubmode: 'new', // 'new' | 'rejoin'
  roomCode: '',
  snapshot: null,
  matchReveal: null,
  showMatch: false,
  isUnwrapping: false,
  confirmReset: false,
  drawer: '', // '' | 'wishlist' | 'rules' | 'roster'
  busy: false,
  error: '',
  eventSource: null,
  syncTimer: null,
  syncInFlight: false,
  drafts: {
    createTitle: 'North Pole Gift Swap',
    createName: '',
    createBudget: '',
    createDate: '',
    createWishlist: '',
    createPin: '',
    joinCode: '',
    joinName: '',
    joinWishlist: '',
    joinPin: '',
    addFriendName: '',
    myWishlist: '',
    exGiverId: '',
    exExcludedId: '',
    exMutual: true,
  },
};

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

async function copyText(text, successMessage = 'Copied!') {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    sound.playPop();
    showToast(successMessage);
  } catch {
    showToast('Copy failed — please copy manually.');
  }
}

function loadSavedRooms() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function getRoomCreds(code) {
  if (!code) return {};
  return loadSavedRooms()[code.toUpperCase()] || {};
}

function saveRoomCreds(code, creds) {
  const upper = code.toUpperCase();
  const all = loadSavedRooms();
  all[upper] = { ...(all[upper] || {}), ...creds, updatedAt: Date.now() };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

function getRecentRoomsList() {
  return Object.entries(loadSavedRooms())
    .map(([code, data]) => ({ code, ...data }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 3);
}

async function apiFetch(path, { method = 'GET', body, code } = {}) {
  const creds = code ? getRoomCreds(code) : {};
  const headers = { 'Content-Type': 'application/json' };
  if (creds.playerToken) headers['X-Player-Token'] = creds.playerToken;
  if (creds.hostToken) headers['X-Host-Token'] = creds.hostToken;

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function closeEventStream() {
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
  if (state.syncTimer) {
    window.clearInterval(state.syncTimer);
    state.syncTimer = null;
  }
}

function applyIncomingSnapshot(nextSnapshot, explicitReason = '') {
  if (!nextSnapshot) return;
  const prev = state.snapshot;
  const prevJson = prev ? JSON.stringify(prev) : '';
  const nextJson = JSON.stringify(nextSnapshot);
  if (prevJson === nextJson) return;

  const prevStatus = prev?.room?.status;
  const nextStatus = nextSnapshot.room?.status;
  const prevCount = prev?.participants?.length || 0;
  const nextCount = nextSnapshot.participants?.length || 0;

  state.snapshot = nextSnapshot;
  if (state.snapshot?.me) {
    state.drafts.myWishlist = state.snapshot.me.wishlist || '';
  }

  if (nextStatus === 'drawn' && prevStatus === 'lobby') {
    state.drawer = '';
    sound.playDrawFanfare();
    snowFx.burstConfetti({ count: 95 });
    santa.react('celebrate', 2200);
    showToast('Names have been drawn — reveal your match.');
  } else if (nextStatus === 'lobby' && prevStatus === 'drawn') {
    state.matchReveal = null;
    state.showMatch = false;
    state.drawer = '';
    showToast('Host reset the room.');
  } else if (
    explicitReason === 'player-joined' ||
    explicitReason === 'player-added' ||
    nextCount > prevCount
  ) {
    sound.playPop();
  } else if (
    (explicitReason === 'player-updated' || nextStatus === 'drawn') &&
    state.showMatch &&
    nextStatus === 'drawn'
  ) {
    refreshMatchSilently();
  }

  renderPreservingFocus();
}

async function syncRoomNow(code) {
  if (state.view !== 'room' || state.roomCode !== code || state.syncInFlight) return;
  state.syncInFlight = true;
  try {
    const latest = await apiFetch(`/api/rooms/${encodeURIComponent(code)}`, { code });
    if (state.view === 'room' && state.roomCode === code) {
      applyIncomingSnapshot(latest);
    }
  } catch {
    // ignore transient background sync failures
  } finally {
    state.syncInFlight = false;
  }
}

function connectEventStream(code) {
  closeEventStream();
  const creds = getRoomCreds(code);
  const qs = new URLSearchParams();
  if (creds.playerToken) qs.set('playerToken', creds.playerToken);
  if (creds.hostToken) qs.set('hostToken', creds.hostToken);

  const es = new EventSource(`/api/rooms/${encodeURIComponent(code)}/events?${qs.toString()}`);
  state.eventSource = es;

  es.addEventListener('room-update', (event) => {
    try {
      const payload = JSON.parse(event.data);
      applyIncomingSnapshot(payload.snapshot, payload.reason || '');
    } catch {
      // ignore malformed events
    }
  });

  // Cross-instance fallback polling for serverless deployments (Vercel Fluid Compute)
  state.syncTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      syncRoomNow(code);
    }
  }, 3500);
}

async function refreshMatchSilently() {
  try {
    state.matchReveal = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/reveal`, {
      code: state.roomCode,
    });
    renderPreservingFocus();
  } catch {
    // ignore
  }
}

function updateUrlQuery(code) {
  const url = new URL(window.location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  url.searchParams.delete('player');
  window.history.replaceState({}, '', url.toString());
}

async function enterRoom(code) {
  const upper = code.trim().toUpperCase();
  state.error = '';
  state.busy = true;
  render();

  try {
    const snapshot = await apiFetch(`/api/rooms/${encodeURIComponent(upper)}`, { code: upper });
    state.view = 'room';
    state.roomCode = snapshot.room.code;
    state.snapshot = snapshot;
    state.confirmReset = false;
    state.drawer = '';
    state.matchReveal = null;
    state.showMatch = false;
    if (snapshot.me) {
      state.drafts.myWishlist = snapshot.me.wishlist || '';
    }
    saveRoomCreds(snapshot.room.code, {
      title: snapshot.room.title,
      ...(snapshot.me ? { name: snapshot.me.name, playerToken: snapshot.me.token } : {}),
    });
    updateUrlQuery(snapshot.room.code);
    connectEventStream(snapshot.room.code);
  } catch (err) {
    state.view = 'landing';
    state.landingTab = 'join';
    state.drafts.joinCode = upper;
    state.error = err.message;
  } finally {
    state.busy = false;
    render();
    frozenCard.syncSize();
  }
}

function goHome() {
  closeEventStream();
  state.view = 'landing';
  state.roomCode = '';
  state.snapshot = null;
  state.matchReveal = null;
  state.showMatch = false;
  state.drawer = '';
  state.error = '';
  updateUrlQuery('');
  sound.playPop();
  render();
}

function renderTopbar() {
  soundToggleBtn.innerHTML = sound.isMuted() ? ICON.soundOff : ICON.soundOn;
  if (state.view === 'room' && state.snapshot) {
    navHomeBtn.classList.remove('hidden');
    roomCodePill.classList.remove('hidden');
    roomCodePill.innerHTML = `<span>${esc(state.snapshot.room.code)}</span>${ICON.copy}`;
  } else {
    navHomeBtn.classList.add('hidden');
    roomCodePill.classList.add('hidden');
  }
}

function renderLanding() {
  const recent = getRecentRoomsList();
  const isCreate = state.landingTab === 'create';

  return `
    <p class="subtitle" style="margin-bottom:16px">Draw names privately with friends in the snow.</p>

    ${state.error ? `<div class="error-banner" style="margin-bottom:12px">${esc(state.error)}</div>` : ''}

    <div class="tabs" role="tablist">
      <button type="button" class="tab-btn ${isCreate ? 'active' : ''}" data-tab="create">New Room</button>
      <button type="button" class="tab-btn ${!isCreate ? 'active' : ''}" data-tab="join">Join</button>
    </div>

    ${
      isCreate
        ? `
      <form id="create-room-form" class="stack">
        <input class="input" id="create-title" type="text" maxlength="60" required placeholder="Party Name (e.g. North Pole Swap)" value="${esc(state.drafts.createTitle)}">
        <input class="input" id="create-name" type="text" maxlength="40" required placeholder="Your Name" value="${esc(state.drafts.createName)}">

        ${
          state.showLandingExtras
            ? `
          <div class="grid-2">
            <input class="input" id="create-budget" type="text" maxlength="40" placeholder="Budget (e.g. $25)" value="${esc(state.drafts.createBudget)}">
            <input class="input" id="create-date" type="text" maxlength="40" placeholder="Date (e.g. Dec 25)" value="${esc(state.drafts.createDate)}">
          </div>
          <input class="input" id="create-wishlist" type="text" maxlength="240" placeholder="Your wishlist (optional)" value="${esc(state.drafts.createWishlist)}">
          <input class="input" id="create-pin" type="password" inputmode="numeric" maxlength="12" placeholder="4-digit PIN (optional)" value="${esc(state.drafts.createPin)}">
        `
            : ''
        }

        <button type="button" class="link-btn" id="toggle-landing-extras">
          ${state.showLandingExtras ? '− Hide extra options' : '+ Add budget, wishlist, or PIN'}
        </button>

        <button type="submit" class="btn btn-santa" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Starting...' : 'Create Room'}
        </button>
      </form>
    `
        : `
      <form id="join-room-form" class="stack">
        <input class="input code-input" id="join-code" type="text" maxlength="12" required placeholder="ROOM CODE" value="${esc(state.drafts.joinCode)}">
        <input class="input" id="join-name" type="text" maxlength="40" required placeholder="Your Name" value="${esc(state.drafts.joinName)}">

        ${
          state.joinSubmode === 'rejoin'
            ? `<input class="input" id="join-pin" type="password" inputmode="numeric" maxlength="12" required placeholder="Your Secret PIN" value="${esc(state.drafts.joinPin)}">`
            : state.showLandingExtras
            ? `
              <input class="input" id="join-wishlist" type="text" maxlength="240" placeholder="Your wishlist (optional)" value="${esc(state.drafts.joinWishlist)}">
              <input class="input" id="join-pin" type="password" inputmode="numeric" maxlength="12" placeholder="4-digit PIN (optional)" value="${esc(state.drafts.joinPin)}">
            `
            : ''
        }

        <div class="action-strip">
          ${
            state.joinSubmode === 'new'
              ? `<button type="button" class="link-btn" id="toggle-landing-extras">${state.showLandingExtras ? '− Less' : '+ Wishlist / PIN'}</button>`
              : ''
          }
          <button type="button" class="link-btn" id="toggle-join-submode">
            ${state.joinSubmode === 'new' ? 'Returning? Use PIN' : 'New player? Join here'}
          </button>
        </div>

        <button type="submit" class="btn btn-santa" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Entering...' : state.joinSubmode === 'rejoin' ? 'Unlock My Match' : 'Join Room'}
        </button>
      </form>
    `
    }

    ${
      recent.length > 0
        ? `
      <div style="margin-top:14px">
        <div class="roster-pills">
          ${recent
            .map(
              (r) => `
            <button type="button" class="pill-btn" data-open-room="${esc(r.code)}">
              ${esc(r.code)}
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    `
        : ''
    }
  `;
}

function deduplicateExclusions(exclusions) {
  const pairSet = new Set(exclusions.map((e) => `${e.giverId}:${e.excludedId}`));
  const seen = new Set();
  const display = [];
  for (const e of exclusions) {
    const f = `${e.giverId}:${e.excludedId}`;
    const r = `${e.excludedId}:${e.giverId}`;
    if (seen.has(f)) continue;
    if (pairSet.has(r)) {
      seen.add(f);
      seen.add(r);
      display.push({
        id: e.id,
        reverseId: exclusions.find((x) => x.giverId === e.excludedId && x.excludedId === e.giverId)?.id,
        label: `${e.giverName} ↔ ${e.excludedName}`,
      });
    } else {
      seen.add(f);
      display.push({ id: e.id, reverseId: null, label: `${e.giverName} → ${e.excludedName}` });
    }
  }
  return display;
}

function renderRoom() {
  const { room, participants, exclusions, me } = state.snapshot;
  const isDrawn = room.status === 'drawn';
  const unwrappedCount = participants.filter((p) => p.hasRevealed).length;
  const wrappedCount = participants.filter((p) => p.giftStatus === 'wrapped').length;
  const displayExclusions = deduplicateExclusions(exclusions);

  const metaItems = [];
  if (room.budget) metaItems.push(`Budget: ${esc(room.budget)}`);
  if (room.eventDate) metaItems.push(`Date: ${esc(room.eventDate)}`);

  return `
    <div class="stack">
      <div class="title-block" style="margin-bottom:2px">
        <h1>${esc(room.title)}</h1>
        ${metaItems.length > 0 ? `<div class="meta-line">${metaItems.join(' · ')}</div>` : ''}
      </div>

      ${state.error ? `<div class="error-banner">${esc(state.error)}</div>` : ''}

      <!-- Unidentified Visitor -->
      ${
        !me
          ? `
        <form id="inline-room-join-form" class="soft-box stack">
          <p class="subtitle">${isDrawn ? 'Enter your Name & PIN to peek at your match.' : 'Enter your name to join this Secret Santa!'}</p>
          <input class="input" id="inline-join-name" type="text" maxlength="40" required placeholder="Your Name" value="${esc(state.drafts.joinName)}">
          ${
            isDrawn
              ? `<input class="input" id="inline-join-pin" type="password" inputmode="numeric" maxlength="12" required placeholder="Your Secret PIN" value="${esc(state.drafts.joinPin)}">`
              : ''
          }
          <button type="submit" class="btn btn-santa" ${state.busy ? 'disabled' : ''}>
            ${isDrawn ? 'Unlock Match' : 'Join Room'}
          </button>
        </form>
      `
          : ''
      }

      <!-- LOBBY VIEW (Minimal & Focused) -->
      ${
        !isDrawn
          ? `
        <div class="roster-pills">
          ${participants
            .map((p) => {
              const isMe = me && p.id === me.id;
              return `
              <span class="player-pill ${isMe ? 'is-me' : ''}">
                <span class="status-dot ${p.isHost ? 'host' : 'member'}"></span>
                ${esc(p.name)}
                ${
                  room.isHost && p.inviteToken && !isMe
                    ? `<button type="button" class="mini-act" data-copy-player-link="${esc(p.inviteToken)}" data-player-name="${esc(p.name)}" title="Copy ${esc(p.name)}'s private link">${ICON.link}</button>`
                    : ''
                }
                ${
                  room.isHost && !p.isHost
                    ? `<button type="button" class="mini-act" data-remove-player="${p.id}" title="Remove ${esc(p.name)}">✕</button>`
                    : ''
                }
              </span>
            `;
            })
            .join('')}
        </div>

        ${
          room.isHost
            ? `
          <form id="add-friend-form" class="inline-row">
            <input class="input" id="add-friend-name" type="text" maxlength="40" required placeholder="Add a friend's name..." value="${esc(state.drafts.addFriendName)}">
            <button type="submit" class="btn btn-sm">+ Add</button>
          </form>
        `
            : ''
        }

        <div class="action-strip">
          <button type="button" class="pill-btn gold" id="copy-room-link-btn">${ICON.link} Invite Link</button>
          ${me ? `<button type="button" class="pill-btn" data-drawer="wishlist">${ICON.note} My Wishlist</button>` : ''}
          ${room.isHost ? `<button type="button" class="pill-btn" data-drawer="rules">${ICON.sliders} Rules${displayExclusions.length ? ` (${displayExclusions.length})` : ''}</button>` : ''}
        </div>

        ${
          state.drawer === 'wishlist' && me
            ? `
          <form id="my-wishlist-form" class="soft-box inline-row">
            <input class="input" id="my-wishlist-input" type="text" maxlength="240" placeholder="Gift ideas for your Santa..." value="${esc(state.drafts.myWishlist)}">
            <button type="submit" class="btn btn-sm">Save</button>
          </form>
        `
            : ''
        }

        ${
          state.drawer === 'rules' && room.isHost
            ? `
          <div class="soft-box stack">
            <form id="edit-room-form" class="stack">
              <div class="grid-2">
                <input class="input" id="edit-room-budget" type="text" maxlength="40" placeholder="Budget (e.g. $25)" value="${esc(room.budget)}">
                <input class="input" id="edit-room-date" type="text" maxlength="40" placeholder="Date (e.g. Dec 25)" value="${esc(room.eventDate)}">
              </div>
              <button type="submit" class="btn btn-sm">Save Budget &amp; Date</button>
            </form>

            ${
              participants.length >= 2
                ? `
              <form id="add-exclusion-form" class="stack" style="padding-top:8px;border-top:1px solid var(--border-soft)">
                <div class="subtitle" style="font-size:12px">Keep two people from drawing each other</div>
                <div class="inline-row">
                  <select class="input" id="ex-giver">
                    <option value="">Person A</option>
                    ${participants.map((p) => `<option value="${p.id}" ${String(state.drafts.exGiverId) === String(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                  </select>
                  <span>×</span>
                  <select class="input" id="ex-excluded">
                    <option value="">Person B</option>
                    ${participants.map((p) => `<option value="${p.id}" ${String(state.drafts.exExcludedId) === String(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                  </select>
                  <button type="submit" class="btn btn-sm">Add</button>
                </div>
                <label class="checkbox-row">
                  <input type="checkbox" id="ex-mutual" ${state.drafts.exMutual ? 'checked' : ''}>
                  Mutual (both ways)
                </label>
              </form>
            `
                : ''
            }

            ${
              displayExclusions.length > 0
                ? `
              <div class="chips-wrap">
                ${displayExclusions
                  .map(
                    (ex) => `
                  <span class="chip">
                    ${esc(ex.label)}
                    <button type="button" data-remove-exclusion="${ex.id}" data-remove-exclusion-rev="${ex.reverseId || ''}">✕</button>
                  </span>
                `
                  )
                  .join('')}
              </div>
            `
                : ''
            }
          </div>
        `
            : ''
        }

        ${
          room.isHost
            ? `
          <button type="button" class="btn btn-gold" id="draw-names-btn" ${participants.length < 2 || state.busy ? 'disabled' : ''}>
            ${participants.length < 2 ? 'Add 1 more player to draw' : `Draw Names (${participants.length} Players)`}
          </button>
        `
            : `<p class="subtitle">Waiting for host to draw names...</p>`
        }
      `
          : `
        <!-- DRAWN / REVEAL VIEW (Clean & Premium) -->
        <div class="meta-line">
          <span>${unwrappedCount}/${participants.length} Revealed</span>
          ${wrappedCount > 0 ? `<span>· ${wrappedCount} Wrapped</span>` : ''}
        </div>

        ${
          me
            ? state.showMatch && state.matchReveal
              ? `
            <div class="match-card">
              <div class="match-label">You Are Secret Santa For</div>
              <div class="match-name">${esc(state.matchReveal.match.name)}</div>
              ${
                state.matchReveal.match.wishlist
                  ? `<div class="match-note">Wishlist: ${esc(state.matchReveal.match.wishlist)}</div>`
                  : ''
              }
              <div class="action-strip">
                <button type="button" class="btn btn-sm" id="hide-match-btn">Hide</button>
                <button type="button" class="btn btn-sm ${me.giftStatus === 'wrapped' ? 'btn-gold' : ''}" id="toggle-wrapped-btn">
                  ${me.giftStatus === 'wrapped' ? 'Wrapped' : 'Mark Wrapped'}
                </button>
              </div>
            </div>
          `
              : `
            <div class="sealed-panel">
              <div class="sealed-eyebrow">Secret Assignment</div>
              <p class="subtitle" style="margin:6px 0 14px">
                ${me.hasRevealed ? 'Tap below whenever you want to view your match.' : 'Your Secret Santa match is sealed and ready.'}
              </p>
              <button type="button" class="btn btn-santa" id="unwrap-cta-btn" ${state.isUnwrapping ? 'disabled' : ''}>
                ${state.isUnwrapping ? 'Revealing...' : me.hasRevealed ? 'View My Match' : 'Reveal My Match'}
              </button>
            </div>
          `
            : ''
        }

        <div class="action-strip">
          ${me ? `<button type="button" class="link-btn" data-drawer="wishlist">My Wishlist</button>` : ''}
          <button type="button" class="link-btn" data-drawer="roster">Status (${participants.length})</button>
          ${
            room.isHost
              ? `<button type="button" class="link-btn" id="reset-room-btn">${state.confirmReset ? 'Confirm Redraw?' : 'Redraw'}</button>`
              : ''
          }
        </div>

        ${
          state.drawer === 'wishlist' && me
            ? `
          <form id="my-wishlist-form" class="soft-box inline-row">
            <input class="input" id="my-wishlist-input" type="text" maxlength="240" placeholder="Gift ideas for your Santa..." value="${esc(state.drafts.myWishlist)}">
            <button type="submit" class="btn btn-sm">Save</button>
          </form>
        `
            : ''
        }

        ${
          state.drawer === 'roster'
            ? `
          <div class="soft-box roster-pills">
            ${participants
              .map(
                (p) => `
              <span class="player-pill ${me && p.id === me.id ? 'is-me' : ''}">
                <span class="status-dot ${p.giftStatus === 'wrapped' ? 'wrapped' : p.hasRevealed ? 'revealed' : 'pending'}"></span>
                ${esc(p.name)}
                ${
                  room.isHost && p.inviteToken && !(me && p.id === me.id)
                    ? `<button type="button" class="mini-act" data-copy-player-link="${esc(p.inviteToken)}" data-player-name="${esc(p.name)}" title="Copy private link">${ICON.link}</button>`
                    : ''
                }
              </span>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }
      `
      }
    </div>
  `;
}

function render() {
  renderTopbar();
  appRoot.innerHTML = state.view === 'room' && state.snapshot ? renderRoom() : renderLanding();
}

function renderPreservingFocus() {
  const active = document.activeElement;
  const activeId = active && appRoot.contains(active) ? active.id : '';
  const selStart = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
  const selEnd = active && typeof active.selectionEnd === 'number' ? active.selectionEnd : null;

  render();

  if (activeId) {
    const nextEl = document.getElementById(activeId);
    if (nextEl) {
      nextEl.focus({ preventScroll: true });
      if (selStart !== null && typeof nextEl.setSelectionRange === 'function') {
        try {
          nextEl.setSelectionRange(selStart, selEnd);
        } catch {
          // ignore
        }
      }
    }
  }
}

function syncDraftFromElement(t) {
  switch (t.id) {
    case 'create-title': state.drafts.createTitle = t.value; break;
    case 'create-name': state.drafts.createName = t.value; break;
    case 'create-budget': state.drafts.createBudget = t.value; break;
    case 'create-date': state.drafts.createDate = t.value; break;
    case 'create-wishlist': state.drafts.createWishlist = t.value; break;
    case 'create-pin': state.drafts.createPin = t.value; break;
    case 'join-code': state.drafts.joinCode = t.value.toUpperCase(); break;
    case 'join-name':
    case 'inline-join-name': state.drafts.joinName = t.value; break;
    case 'join-pin':
    case 'inline-join-pin': state.drafts.joinPin = t.value; break;
    case 'join-wishlist': state.drafts.joinWishlist = t.value; break;
    case 'add-friend-name': state.drafts.addFriendName = t.value; break;
    case 'my-wishlist-input': state.drafts.myWishlist = t.value; break;
    case 'ex-giver': state.drafts.exGiverId = t.value; break;
    case 'ex-excluded': state.drafts.exExcludedId = t.value; break;
    case 'ex-mutual': state.drafts.exMutual = t.checked; break;
    default: break;
  }
}

appRoot.addEventListener('input', (e) => syncDraftFromElement(e.target));
appRoot.addEventListener('change', (e) => syncDraftFromElement(e.target));

navHomeBtn.addEventListener('click', goHome);

soundToggleBtn.addEventListener('click', () => {
  const muted = sound.toggleMute();
  renderTopbar();
  showToast(muted ? 'Sound effects muted' : 'Sound effects on');
});

roomCodePill.addEventListener('click', () => {
  if (!state.snapshot) return;
  const link = `${window.location.origin}/?room=${encodeURIComponent(state.snapshot.room.code)}`;
  copyText(link, `Copied invite link (${state.snapshot.room.code})`);
});

appRoot.addEventListener('click', async (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) {
    state.landingTab = tabBtn.dataset.tab;
    state.error = '';
    sound.playPop();
    render();
    return;
  }

  if (e.target.id === 'toggle-landing-extras') {
    state.showLandingExtras = !state.showLandingExtras;
    sound.playPop();
    render();
    return;
  }

  if (e.target.id === 'toggle-join-submode') {
    state.joinSubmode = state.joinSubmode === 'new' ? 'rejoin' : 'new';
    state.error = '';
    sound.playPop();
    render();
    return;
  }

  const drawerBtn = e.target.closest('[data-drawer]');
  if (drawerBtn) {
    const next = drawerBtn.dataset.drawer;
    state.drawer = state.drawer === next ? '' : next;
    sound.playPop();
    render();
    return;
  }

  const openRoomBtn = e.target.closest('[data-open-room]');
  if (openRoomBtn) {
    sound.playPop();
    enterRoom(openRoomBtn.dataset.openRoom);
    return;
  }

  if (e.target.id === 'copy-room-link-btn') {
    const link = `${window.location.origin}/?room=${encodeURIComponent(state.roomCode)}`;
    copyText(link, 'Invite link copied!');
    return;
  }

  const copyPlayerBtn = e.target.closest('[data-copy-player-link]');
  if (copyPlayerBtn) {
    const token = copyPlayerBtn.dataset.copyPlayerLink;
    const playerName = copyPlayerBtn.dataset.playerName || 'friend';
    const link = `${window.location.origin}/?room=${encodeURIComponent(state.roomCode)}&player=${encodeURIComponent(token)}`;
    copyText(link, `Copied private link for ${playerName}!`);
    return;
  }

  const removePlayerBtn = e.target.closest('[data-remove-player]');
  if (removePlayerBtn) {
    const id = Number(removePlayerBtn.dataset.removePlayer);
    try {
      const res = await apiFetch(
        `/api/rooms/${encodeURIComponent(state.roomCode)}/participants/${id}`,
        { method: 'DELETE', code: state.roomCode }
      );
      state.snapshot = res.snapshot;
      sound.playPop();
      render();
    } catch (err) {
      state.error = err.message;
      render();
    }
    return;
  }

  const removeExBtn = e.target.closest('[data-remove-exclusion]');
  if (removeExBtn) {
    const exId = Number(removeExBtn.dataset.removeExclusion);
    const revId = removeExBtn.dataset.removeExclusionRev ? Number(removeExBtn.dataset.removeExclusionRev) : null;
    try {
      let res = await apiFetch(
        `/api/rooms/${encodeURIComponent(state.roomCode)}/exclusions/${exId}`,
        { method: 'DELETE', code: state.roomCode }
      );
      if (revId) {
        res = await apiFetch(
          `/api/rooms/${encodeURIComponent(state.roomCode)}/exclusions/${revId}`,
          { method: 'DELETE', code: state.roomCode }
        );
      }
      state.snapshot = res.snapshot;
      sound.playPop();
      render();
    } catch (err) {
      state.error = err.message;
      render();
    }
    return;
  }

  if (e.target.id === 'draw-names-btn') {
    state.error = '';
    state.busy = true;
    render();
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/draw`, {
        method: 'POST',
        code: state.roomCode,
      });
      state.snapshot = res.snapshot;
      state.drawer = '';
      sound.playDrawFanfare();
      snowFx.burstConfetti({ count: 110 });
      santa.react('celebrate', 2400);
    } catch (err) {
      state.error = err.message;
      santa.react('oops', 1400);
    } finally {
      state.busy = false;
      render();
    }
    return;
  }

  if (e.target.id === 'reset-room-btn') {
    if (!state.confirmReset) {
      state.confirmReset = true;
      sound.playPop();
      render();
      return;
    }
    state.confirmReset = false;
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/reset`, {
        method: 'POST',
        code: state.roomCode,
      });
      state.snapshot = res.snapshot;
      state.matchReveal = null;
      state.showMatch = false;
      state.drawer = '';
      sound.playPop();
      showToast('Room reset!');
    } catch (err) {
      state.error = err.message;
    }
    render();
    return;
  }

  const unwrapTarget = e.target.closest('#unwrap-cta-btn');
  if (unwrapTarget && !state.isUnwrapping) {
    state.error = '';
    state.isUnwrapping = true;
    sound.playPop();
    const ctaRect = unwrapTarget.getBoundingClientRect();
    render();

    try {
      const [reveal] = await Promise.all([
        apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/reveal`, { code: state.roomCode }),
        new Promise((r) => setTimeout(r, 260)),
      ]);
      state.matchReveal = reveal;
      state.showMatch = true;
      state.isUnwrapping = false;

      state.snapshot = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}`, { code: state.roomCode });
      sound.playRevealJingle();
      santa.react('celebrate', 2400);
      snowFx.burstConfetti({
        count: 95,
        originX: ctaRect ? ctaRect.left + ctaRect.width / 2 : window.innerWidth / 2,
        originY: ctaRect ? ctaRect.top + ctaRect.height / 2 : window.innerHeight * 0.45,
      });
    } catch (err) {
      state.isUnwrapping = false;
      state.error = err.message;
    }
    render();
    return;
  }

  if (e.target.id === 'hide-match-btn') {
    state.showMatch = false;
    sound.playPop();
    render();
    return;
  }

  if (e.target.id === 'toggle-wrapped-btn') {
    const current = state.snapshot?.me?.giftStatus;
    const nextStatus = current === 'wrapped' ? 'pending' : 'wrapped';
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/me/status`, {
        method: 'PATCH',
        code: state.roomCode,
        body: { giftStatus: nextStatus },
      });
      state.snapshot = res.snapshot;
      if (nextStatus === 'wrapped') {
        sound.playBell();
        snowFx.burstConfetti({ count: 55 });
        santa.react('wink', 1400);
        showToast('Marked as wrapped');
      } else {
        sound.playPop();
      }
      render();
    } catch (err) {
      state.error = err.message;
      render();
    }
  }
});

appRoot.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;

  if (form.id === 'create-room-form') {
    state.error = '';
    state.busy = true;
    render();
    try {
      const created = await apiFetch('/api/rooms', {
        method: 'POST',
        body: {
          title: state.drafts.createTitle,
          hostName: state.drafts.createName,
          budget: state.drafts.createBudget,
          eventDate: state.drafts.createDate,
          wishlist: state.drafts.createWishlist,
          pin: state.drafts.createPin,
        },
      });
      saveRoomCreds(created.code, {
        hostToken: created.hostToken,
        playerToken: created.playerToken,
        title: created.snapshot.room.title,
        name: created.snapshot.me?.name,
      });
      sound.playBell();
      snowFx.burstConfetti({ count: 70 });
      santa.react('celebrate', 1800);
      state.drafts.createPin = '';
      await enterRoom(created.code);
    } catch (err) {
      state.busy = false;
      state.error = err.message;
      santa.react('oops', 1400);
      render();
    }
    return;
  }

  if (form.id === 'join-room-form') {
    const code = state.drafts.joinCode.trim().toUpperCase();
    state.error = '';
    state.busy = true;
    render();
    try {
      if (state.joinSubmode === 'rejoin') {
        const res = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/rejoin`, {
          method: 'POST',
          body: { name: state.drafts.joinName, pin: state.drafts.joinPin },
        });
        saveRoomCreds(code, {
          playerToken: res.playerToken,
          ...(res.hostToken ? { hostToken: res.hostToken } : {}),
          title: res.snapshot.room.title,
          name: res.snapshot.me?.name,
        });
      } else {
        const res = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          body: {
            name: state.drafts.joinName,
            wishlist: state.drafts.joinWishlist,
            pin: state.drafts.joinPin,
          },
        });
        saveRoomCreds(code, {
          playerToken: res.playerToken,
          title: res.snapshot.room.title,
          name: res.snapshot.me?.name,
        });
      }
      sound.playBell();
      santa.react('wink', 1400);
      state.drafts.joinPin = '';
      await enterRoom(code);
    } catch (err) {
      state.busy = false;
      state.error = err.message;
      santa.react('oops', 1400);
      render();
    }
    return;
  }

  if (form.id === 'inline-room-join-form') {
    const isDrawn = state.snapshot?.room?.status === 'drawn';
    state.error = '';
    state.busy = true;
    render();
    try {
      const endpoint = isDrawn ? 'rejoin' : 'join';
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/${endpoint}`, {
        method: 'POST',
        body: { name: state.drafts.joinName, pin: state.drafts.joinPin },
      });
      saveRoomCreds(state.roomCode, {
        playerToken: res.playerToken,
        ...(res.hostToken ? { hostToken: res.hostToken } : {}),
        title: res.snapshot.room.title,
        name: res.snapshot.me?.name,
      });
      sound.playBell();
      state.drafts.joinPin = '';
      await enterRoom(state.roomCode);
    } catch (err) {
      state.busy = false;
      state.error = err.message;
      render();
    }
    return;
  }

  if (form.id === 'edit-room-form') {
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}`, {
        method: 'PATCH',
        code: state.roomCode,
        body: {
          budget: document.getElementById('edit-room-budget').value,
          eventDate: document.getElementById('edit-room-date').value,
        },
      });
      state.snapshot = res.snapshot;
      sound.playPop();
      showToast('Saved!');
    } catch (err) {
      state.error = err.message;
    }
    render();
    return;
  }

  if (form.id === 'my-wishlist-form') {
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/me`, {
        method: 'PATCH',
        code: state.roomCode,
        body: { wishlist: state.drafts.myWishlist },
      });
      state.snapshot = res.snapshot;
      state.drawer = '';
      sound.playPop();
      showToast('Wishlist saved!');
    } catch (err) {
      state.error = err.message;
    }
    render();
    return;
  }

  if (form.id === 'add-friend-form') {
    state.error = '';
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/participants`, {
        method: 'POST',
        code: state.roomCode,
        body: { name: state.drafts.addFriendName },
      });
      state.snapshot = res.snapshot;
      state.drafts.addFriendName = '';
      sound.playBell();
    } catch (err) {
      state.error = err.message;
    }
    render();
    return;
  }

  if (form.id === 'add-exclusion-form') {
    state.error = '';
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/exclusions`, {
        method: 'POST',
        code: state.roomCode,
        body: {
          giverId: Number(state.drafts.exGiverId),
          excludedId: Number(state.drafts.exExcludedId),
          bidirectional: state.drafts.exMutual,
        },
      });
      state.snapshot = res.snapshot;
      state.drafts.exGiverId = '';
      state.drafts.exExcludedId = '';
      sound.playPop();
    } catch (err) {
      state.error = err.message;
    }
    render();
  }
});

const intro = initIntroPage({
  onPlay: () => {
    sound.playBell();
    snowFx.burstConfetti({ count: 70 });
    mainStage.classList.remove('hidden');
    santa.react('celebrate', 1600);
    render();
    frozenCard.syncSize();
  },
});

(function boot() {
  const params = new URLSearchParams(window.location.search);
  const roomParam = (params.get('room') || '').trim().toUpperCase();
  const playerParam = (params.get('player') || '').trim();

  if (roomParam && playerParam) {
    saveRoomCreds(roomParam, { playerToken: playerParam });
  }

  if (roomParam) {
    mainStage.classList.remove('hidden');
    enterRoom(roomParam);
    frozenCard.syncSize();
  } else {
    intro.show();
  }
})();
