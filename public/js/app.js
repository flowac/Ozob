import {
  MAX_MESSAGE_LENGTH,
  normalizeMessage,
  validateMessage,
  validateUsername,
} from './moderation.js';
import { postMessage, createAdaptivePoller } from './chat-client.js';
import {
  BREACH_DURATION_MS,
  createBreachPuzzle,
  createBreachState,
  isCellSelectable,
  selectCell,
  expireBreach,
  getMatchedPrefixLength,
  parseHiddenIds,
  serializeHiddenIds,
} from './breach.js';

const THEME_STORAGE_KEY = 'ozob_theme_v1';
const HANDLE_STORAGE_KEY = 'ozob_handle_v1';
// let them think they're netrunners.
const HIDDEN_STORAGE_KEY = 'local_placebo_deleted';
const PURGE_TOKEN_STORAGE_KEY = 'ozob_purge_token_v1';

const portraitBtn = document.getElementById('portrait-btn');
const lightboxModal = document.getElementById('lightbox-modal');
const lightboxClose = document.getElementById('lightbox-close');
const themeToggle = document.getElementById('theme-toggle');
const statusChip = document.getElementById('status-chip');
const redirectNotice = document.getElementById('redirect-notice');
const chatFeed = document.getElementById('chat-feed');
const chatEmpty = document.getElementById('chat-empty');
const newMessagesBtn = document.getElementById('new-messages-btn');
const chatAnnouncer = document.getElementById('chat-announcer');
const chatForm = document.getElementById('chat-form');
const handleInput = document.getElementById('handle-input');
const rerollHandleBtn = document.getElementById('reroll-handle-btn');
const messageInput = document.getElementById('message-input');
const charCounter = document.getElementById('char-counter');
const sendBtn = document.getElementById('send-btn');
const composerStatus = document.getElementById('composer-status');
const elevateBtn = document.getElementById('elevate-btn');

const breachModal = document.getElementById('breach-modal');
const breachClose = document.getElementById('breach-close');
const breachTimerEl = document.getElementById('breach-timer');
const breachBufferEl = document.getElementById('breach-buffer');
const breachAxisHint = document.getElementById('breach-axis-hint');
const breachMatrixEl = document.getElementById('breach-matrix');
const breachSequenceEl = document.getElementById('breach-sequence');
const breachResultEl = document.getElementById('breach-result');
const breachActionBtn = document.getElementById('breach-action-btn');

const seenIds = new Set();
let lastMessageId = null;
let isSending = false;
let cooldownRemaining = 0;
let cooldownTimer = null;

function safeStorageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, val) {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // Ignore storage failures
  }
}

let hiddenIds = parseHiddenIds(safeStorageGet(HIDDEN_STORAGE_KEY));
let purgeTokens = safeStorageGet(PURGE_TOKEN_STORAGE_KEY) === '1' ? 1 : 0;

/* --- Subtle Redirect Notice (justiceforozob -> justiceforbozo) --- */
function initRedirectNotice() {
  try {
    const url = new URL(window.location.href);
    const fromSentinel = url.searchParams.get('from') === 'justiceforozob';
    const fromReferrer =
      typeof document.referrer === 'string' &&
      document.referrer.toLowerCase().includes('justiceforozob');

    if ((fromSentinel || fromReferrer) && redirectNotice) {
      redirectNotice.textContent = '* Redirected from justiceforozob -> justiceforbozo.';
      redirectNotice.hidden = false;
    }

    if (fromSentinel && window.history && typeof window.history.replaceState === 'function') {
      url.searchParams.delete('from');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  } catch {
    // Ignore URL/history errors in restricted environments
  }
}

initRedirectNotice();

/* --- Theme Toggle --- */
function applyTheme(theme) {
  const isLight = theme === 'light';
  if (isLight) {
    document.documentElement.dataset.theme = 'light';
    document.body.dataset.theme = 'light';
  } else {
    delete document.documentElement.dataset.theme;
    delete document.body.dataset.theme;
  }
  themeToggle.textContent = isLight ? 'DARK' : 'LIGHT';
  themeToggle.setAttribute('aria-pressed', String(isLight));
  safeStorageSet(THEME_STORAGE_KEY, isLight ? 'light' : 'dark');
}

applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
themeToggle.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  applyTheme(next);
});

/* --- Media Inspector Lightbox --- */
function openLightbox() {
  lightboxModal.hidden = false;
  lightboxClose.focus();
}

function closeLightbox() {
  if (lightboxModal.hidden) return;
  lightboxModal.hidden = true;
  portraitBtn.focus();
}

portraitBtn.addEventListener('click', openLightbox);
lightboxClose.addEventListener('click', closeLightbox);
lightboxModal.addEventListener('click', (e) => {
  if (e.target === lightboxModal) closeLightbox();
});

/* --- Handle Persistence --- */
const NETRUNNER_HANDLES = [
  'zero_kelvin',
  'proxyghost',
  'nulltrace',
  'chrome_moth',
  'rainwire',
  'deadsector',
  'solderburn',
  'glass_daemon',
  'packetrat',
  'static_echo',
  'hex_drift',
  'coldboot',
  'arc_fault',
  'copperhead',
  'bitrot',
  'signal_loss',
  'neon_rust',
  'burnt_ram',
  'blackout_v',
  'grid_wraith',
  'data_leach',
  'night_relay',
  'cinder_line',
  'echo_shard',
  'wiretap',
  'kestrel_x',
  'ice_shard',
  'sub_level',
  'glitch_fox',
  'rust_jack',
  'b1ackra1n',
  'zearle',
  'netscape',
  'limewire',
  'soulseeker',
  'redsn0w',
  'cydia',
  'winamp',
  'napster',
  'kazaa',
  'emule',
  'winmx',
  'bearshare',
  'mirc',
  'icq',
  'trillian',
  'aim_buddy',
  'geocities',
  'angelfire',
  'altavista',
  'newgrounds',
  'winrar',
  'phrack',
  'slashdot',
  'flash_mx',
  'xanga',
];

const PLAIN_PREFIXES = [
  'anonymous',
  'anon',
  'runner',
  'guest',
  'user',
  'lurker',
  'visitor',
  'citizen',
  'choom',
  'stranger',
  'nobody',
  'nc_local',
];

function generateDefaultHandle() {
  if (Math.random() < 0.5) {
    const prefix = PLAIN_PREFIXES[Math.floor(Math.random() * PLAIN_PREFIXES.length)];
    if (prefix === 'anonymous' || prefix === 'nobody') {
      return Math.random() < 0.5 ? prefix : `${prefix}_${Math.floor(10 + Math.random() * 90)}`;
    }
    return `${prefix}_${Math.floor(10 + Math.random() * 90)}`;
  }

  const base = NETRUNNER_HANDLES[Math.floor(Math.random() * NETRUNNER_HANDLES.length)];
  if (Math.random() < 0.45) {
    const num = Math.floor(2 + Math.random() * 98);
    return `${base}_${num}`;
  }
  return base;
}

function initHandle() {
  const saved = safeStorageGet(HANDLE_STORAGE_KEY);
  if (saved && saved.trim()) {
    handleInput.value = saved;
    return;
  }
  const generated = generateDefaultHandle();
  handleInput.value = generated;
  safeStorageSet(HANDLE_STORAGE_KEY, generated);
}

initHandle();
handleInput.addEventListener('change', () => {
  safeStorageSet(HANDLE_STORAGE_KEY, handleInput.value.trim());
});
rerollHandleBtn.addEventListener('click', () => {
  const prev = handleInput.value.trim();
  let next = generateDefaultHandle();
  for (let i = 0; i < 5 && next === prev; i += 1) {
    next = generateDefaultHandle();
  }
  handleInput.value = next;
  safeStorageSet(HANDLE_STORAGE_KEY, next);
});

/* --- Composer Status & Counter --- */
function setComposerStatus(text, tone = '') {
  composerStatus.textContent = text;
  composerStatus.classList.remove('is-error', 'is-ok');
  if (tone === 'error') composerStatus.classList.add('is-error');
  if (tone === 'ok') composerStatus.classList.add('is-ok');
}

function updateSendButtonState() {
  if (isSending) {
    sendBtn.disabled = true;
    sendBtn.textContent = '[ SENDING ]';
    return;
  }
  if (cooldownRemaining > 0) {
    sendBtn.disabled = true;
    sendBtn.textContent = `[ WAIT ${cooldownRemaining}s ]`;
    return;
  }
  sendBtn.disabled = false;
  sendBtn.textContent = '[ SEND ]';
}

function startCooldown(seconds) {
  if (cooldownTimer !== null) {
    window.clearInterval(cooldownTimer);
    cooldownTimer = null;
  }
  cooldownRemaining = Math.max(1, Math.ceil(seconds));
  updateSendButtonState();

  cooldownTimer = window.setInterval(() => {
    cooldownRemaining -= 1;
    if (cooldownRemaining <= 0) {
      cooldownRemaining = 0;
      window.clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
    updateSendButtonState();
  }, 1000);
}

function updateCharCounter() {
  const normalized = normalizeMessage(messageInput.value);
  const len = Array.from(normalized).length;
  charCounter.textContent = `${len}/${MAX_MESSAGE_LENGTH}`;
  charCounter.classList.toggle('is-over', len > MAX_MESSAGE_LENGTH);
}

messageInput.addEventListener('input', updateCharCounter);
updateCharCounter();

/* --- Local Purge UI State --- */
function updatePurgeControls() {
  const armed = purgeTokens > 0;
  chatFeed.classList.toggle('is-purge-armed', armed);
  elevateBtn.classList.toggle('is-armed', armed);
  elevateBtn.textContent = armed ? '[ LOCAL PURGE: 1 ]' : '[ ELEVATE ACCESS ]';
}

function persistPurgeToken() {
  safeStorageSet(PURGE_TOKEN_STORAGE_KEY, purgeTokens > 0 ? '1' : '0');
}

function persistHiddenIds() {
  // let them think they're netrunners.
  safeStorageSet(HIDDEN_STORAGE_KEY, serializeHiddenIds(hiddenIds));
}

function ensureEmptyState(text) {
  if (!chatEmpty) return;
  chatEmpty.textContent = text;
  if (!chatEmpty.parentNode) {
    chatFeed.appendChild(chatEmpty);
  }
}

updatePurgeControls();

/* --- Message Rendering --- */
function formatTime(epochMs) {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '[--:--]';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `[${hh}:${mm}]`;
}

function isNearBottom() {
  const distance = chatFeed.scrollHeight - chatFeed.scrollTop - chatFeed.clientHeight;
  return distance <= 48;
}

function scrollToBottom() {
  chatFeed.scrollTop = chatFeed.scrollHeight;
  newMessagesBtn.hidden = true;
}

function createDeletedRow(msg) {
  const row = document.createElement('div');
  row.className = 'msg-line msg-chat msg-deleted';
  row.dataset.msgId = String(msg.id);

  const timeEl = document.createElement('span');
  timeEl.className = 'msg-time';
  timeEl.textContent = formatTime(msg.created_at);

  const handleEl = document.createElement('span');
  handleEl.className = 'msg-handle';
  handleEl.textContent = '<SYSTEM>:';

  const bodyEl = document.createElement('span');
  bodyEl.className = 'msg-body';
  bodyEl.textContent = '[COMMENT DELETED BY ADMIN]';

  row.append(timeEl, handleEl, bodyEl);
  return row;
}

function createMessageRow(msg) {
  if (hiddenIds.has(msg.id)) {
    return createDeletedRow(msg);
  }
  const row = document.createElement('div');
  row.className = 'msg-line msg-chat';
  row.dataset.msgId = String(msg.id);
  if (typeof msg.body === 'string' && msg.body.startsWith('>')) {
    row.classList.add('msg-greentext');
  }

  const timeEl = document.createElement('span');
  timeEl.className = 'msg-time';
  timeEl.textContent = formatTime(msg.created_at);

  const handleEl = document.createElement('span');
  handleEl.className = 'msg-handle';
  handleEl.textContent = `<${msg.username}>:`;

  const bodyEl = document.createElement('span');
  bodyEl.className = 'msg-body';
  bodyEl.textContent = msg.body;

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn btn-del-msg';
  delBtn.dataset.msgId = String(msg.id);
  delBtn.setAttribute('aria-label', `Hide message from ${msg.username} locally`);
  delBtn.textContent = '[ DEL ]';

  row.append(timeEl, handleEl, bodyEl, delBtn);
  return row;
}

function appendMessages(messages, isInitialLoad) {
  const wasAtBottom = isInitialLoad || isNearBottom();
  const frag = document.createDocumentFragment();
  const newlyRendered = [];

  for (const msg of messages) {
    if (!msg || typeof msg.id !== 'number') continue;
    if (seenIds.has(msg.id)) continue;
    seenIds.add(msg.id);
    if (lastMessageId === null || msg.id > lastMessageId) {
      lastMessageId = msg.id;
    }
    frag.appendChild(createMessageRow(msg));
    newlyRendered.push(msg);
  }

  if (newlyRendered.length === 0) {
    if (isInitialLoad && !chatFeed.querySelector('.msg-chat')) {
      ensureEmptyState(
        seenIds.size > 0
          ? 'All messages hidden locally.'
          : 'No messages yet. Be the first to speak up for Bozo.',
      );
    }
    return;
  }

  if (chatEmpty && chatEmpty.parentNode) {
    chatEmpty.remove();
  }

  chatFeed.appendChild(frag);

  if (wasAtBottom) {
    scrollToBottom();
  } else {
    newMessagesBtn.hidden = false;
  }

  // Announce ONLY newly appended incremental messages (never full list re-renders)
  if (!isInitialLoad) {
    const latest = newlyRendered[newlyRendered.length - 1];
    chatAnnouncer.textContent = `${latest.username}: ${latest.body}`;
  }
}

chatFeed.addEventListener('click', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;
  const delBtn = target.closest('.btn-del-msg');
  if (!delBtn || purgeTokens <= 0) return;

  const msgId = Number(delBtn.dataset.msgId);
  if (!Number.isSafeInteger(msgId) || msgId <= 0) return;

  hiddenIds.add(msgId);
  persistHiddenIds();

  const row = delBtn.closest('.msg-chat');
  if (row) {
    const timeText = row.querySelector('.msg-time')?.textContent || '[--:--]';
    const deletedRow = document.createElement('div');
    deletedRow.className = 'msg-line msg-chat msg-deleted';
    deletedRow.dataset.msgId = String(msgId);

    const timeEl = document.createElement('span');
    timeEl.className = 'msg-time';
    timeEl.textContent = timeText;

    const handleEl = document.createElement('span');
    handleEl.className = 'msg-handle';
    handleEl.textContent = '<SYSTEM>:';

    const bodyEl = document.createElement('span');
    bodyEl.className = 'msg-body';
    bodyEl.textContent = '[COMMENT DELETED BY ADMIN]';

    deletedRow.append(timeEl, handleEl, bodyEl);
    row.replaceWith(deletedRow);
  }

  purgeTokens = 0;
  persistPurgeToken();
  updatePurgeControls();

  setComposerStatus('Comment deleted.', 'ok');
});

chatFeed.addEventListener('scroll', () => {
  if (isNearBottom()) {
    newMessagesBtn.hidden = true;
  }
});

newMessagesBtn.addEventListener('click', scrollToBottom);

/* --- Connection Status & Adaptive Polling --- */
function updateConnectionStatus(state) {
  if (state === 'reconnecting') {
    statusChip.textContent = 'RECONNECTING';
    statusChip.classList.remove('is-live');
    statusChip.classList.add('is-reconnecting');
  } else {
    statusChip.textContent = 'LIVE';
    statusChip.classList.remove('is-reconnecting');
    statusChip.classList.add('is-live');
  }
}

const poller = createAdaptivePoller({
  getLastId: () => lastMessageId,
  onMessages: (messages, isInitialLoad) => {
    appendMessages(messages, isInitialLoad);
  },
  onStatusChange: updateConnectionStatus,
});

poller.start();

/* --- Breach Protocol Minigame Modal --- */
let breachState = null;
let breachDeadlineMs = null;
let breachTickTimer = null;

function stopBreachTimer() {
  if (breachTickTimer !== null) {
    window.clearInterval(breachTickTimer);
    breachTickTimer = null;
  }
  breachDeadlineMs = null;
}

function updateBreachTimerDisplay(remainingMs) {
  const clamped = Math.max(0, remainingMs);
  breachTimerEl.textContent = `${(clamped / 1000).toFixed(1)}s`;
  breachTimerEl.classList.toggle('is-urgent', clamped < 10000);
}

function startBreachCountdown() {
  if (breachTickTimer !== null) return;
  breachDeadlineMs = Date.now() + BREACH_DURATION_MS;
  updateBreachTimerDisplay(BREACH_DURATION_MS);

  breachTickTimer = window.setInterval(() => {
    if (!breachState || breachState.status === 'won' || breachState.status === 'lost') {
      stopBreachTimer();
      return;
    }
    const remaining = breachDeadlineMs - Date.now();
    if (remaining <= 0) {
      stopBreachTimer();
      updateBreachTimerDisplay(0);
      breachState = expireBreach(breachState);
      renderBreach();
      return;
    }
    updateBreachTimerDisplay(remaining);
  }, 100);
}

function renderBreach() {
  if (!breachState) return;

  // Buffer slots
  const bufFrag = document.createDocumentFragment();
  for (let i = 0; i < breachState.bufferSize; i += 1) {
    const slot = document.createElement('span');
    const code = breachState.buffer[i];
    slot.className = code ? 'breach-slot is-filled' : 'breach-slot';
    slot.textContent = code || '--';
    bufFrag.appendChild(slot);
  }
  breachBufferEl.replaceChildren(bufFrag);

  // Target sequence with matched prefix highlight
  const matchedLen = getMatchedPrefixLength(breachState.buffer, breachState.sequence);
  const seqFrag = document.createDocumentFragment();
  breachState.sequence.forEach((code, idx) => {
    const byteEl = document.createElement('span');
    byteEl.className =
      idx < matchedLen ? 'breach-seq-byte is-matched' : 'breach-seq-byte';
    byteEl.textContent = code;
    seqFrag.appendChild(byteEl);
  });
  breachSequenceEl.replaceChildren(seqFrag);

  // Axis hint
  if (breachState.status === 'won') {
    breachAxisHint.textContent = 'UPLOADED';
  } else if (breachState.status === 'lost') {
    breachAxisHint.textContent = 'LOCKED';
  } else {
    const label = breachState.axis === 'row' ? 'ROW' : 'COL';
    breachAxisHint.textContent = `${label} ${breachState.activeIndex + 1}`;
  }

  // Matrix cells
  const visitedSet = new Set(breachState.visited.map((c) => `${c.row},${c.col}`));
  const matFrag = document.createDocumentFragment();
  breachState.matrix.forEach((rowArr, r) => {
    rowArr.forEach((code, c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const spent = visitedSet.has(`${r},${c}`);
      const selectable = isCellSelectable(breachState, r, c);
      btn.className = 'breach-cell';
      if (spent) btn.classList.add('is-spent');
      else if (selectable) btn.classList.add('is-selectable');
      btn.disabled = !selectable;
      btn.dataset.row = String(r);
      btn.dataset.col = String(c);
      btn.textContent = spent ? '[]' : code;
      btn.setAttribute(
        'aria-label',
        `Row ${r + 1}, Column ${c + 1}, ${spent ? 'spent' : code}`,
      );
      matFrag.appendChild(btn);
    });
  });
  breachMatrixEl.replaceChildren(matFrag);

  // Result & action
  breachResultEl.classList.remove('is-win', 'is-loss');
  if (breachState.status === 'won') {
    breachResultEl.textContent = 'ACCESS GRANTED // +1 LOCAL PURGE TOKEN';
    breachResultEl.classList.add('is-win');
    breachResultEl.hidden = false;
    breachActionBtn.textContent = '[ DEPLOY ]';
    breachActionBtn.hidden = false;
  } else if (breachState.status === 'lost') {
    const why = breachState.reason === 'TIMEOUT' ? 'TIME EXPIRED' : 'BUFFER FULL';
    breachResultEl.textContent = `BREACH FAILED // ${why}`;
    breachResultEl.classList.add('is-loss');
    breachResultEl.hidden = false;
    breachActionBtn.textContent = '[ RETRY ]';
    breachActionBtn.hidden = false;
  } else {
    breachResultEl.hidden = true;
    breachActionBtn.hidden = true;
  }
}

function resetBreachGame() {
  stopBreachTimer();
  const puzzle = createBreachPuzzle();
  breachState = createBreachState(puzzle);
  updateBreachTimerDisplay(BREACH_DURATION_MS);
  renderBreach();
}

function openBreachModal() {
  resetBreachGame();
  breachModal.hidden = false;
  breachClose.focus();
}

function closeBreachModal() {
  if (breachModal.hidden) return;
  stopBreachTimer();
  breachModal.hidden = true;
  elevateBtn.focus();
}

elevateBtn.addEventListener('click', () => {
  if (purgeTokens > 0) {
    setComposerStatus(
      'LOCAL PURGE ARMED — click [ DEL ] on any message to hide it locally.',
      'ok',
    );
    return;
  }
  openBreachModal();
});

breachClose.addEventListener('click', closeBreachModal);
breachModal.addEventListener('click', (e) => {
  if (e.target === breachModal) closeBreachModal();
});

breachMatrixEl.addEventListener('click', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;
  const cellBtn = target.closest('.breach-cell');
  if (!cellBtn || !breachState) return;

  const row = Number(cellBtn.dataset.row);
  const col = Number(cellBtn.dataset.col);
  const wasReady = breachState.status === 'ready';
  const res = selectCell(breachState, row, col);
  if (!res.ok) return;

  breachState = res.state;
  if (wasReady && breachState.status === 'active') {
    startBreachCountdown();
  }

  if (breachState.status === 'won') {
    stopBreachTimer();
    purgeTokens = 1;
    persistPurgeToken();
    updatePurgeControls();
  } else if (breachState.status === 'lost') {
    stopBreachTimer();
  }

  renderBreach();
});

breachActionBtn.addEventListener('click', () => {
  if (breachState?.status === 'won') {
    closeBreachModal();
    setComposerStatus(
      'ACCESS GRANTED — click [ DEL ] on any message to hide it locally.',
      'ok',
    );
  } else {
    resetBreachGame();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!breachModal.hidden) {
    closeBreachModal();
  } else if (!lightboxModal.hidden) {
    closeLightbox();
  }
});

/* --- Form Submit --- */
chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isSending || cooldownRemaining > 0) return;

  const userCheck = validateUsername(handleInput.value);
  if (!userCheck.ok) {
    setComposerStatus(userCheck.error, 'error');
    handleInput.focus();
    return;
  }

  const msgCheck = validateMessage(messageInput.value);
  if (!msgCheck.ok) {
    setComposerStatus(msgCheck.error, 'error');
    messageInput.focus();
    return;
  }

  safeStorageSet(HANDLE_STORAGE_KEY, userCheck.value);
  handleInput.value = userCheck.value;

  isSending = true;
  updateSendButtonState();
  setComposerStatus('');

  try {
    const res = await postMessage({
      username: userCheck.value,
      body: messageInput.value,
    });

    if (res.ok && res.status === 201) {
      // Clear draft ONLY on 201 Created
      messageInput.value = '';
      updateCharCounter();
      appendMessages([res.message], false);
      scrollToBottom();
      poller.notifyActivity();
      setComposerStatus('Message sent.', 'ok');
    } else {
      // Preserve draft text on any error
      setComposerStatus(res.error || 'Could not send message.', 'error');
      if (res.status === 429 && res.retryAfter) {
        startCooldown(res.retryAfter);
      }
    }
  } catch {
    setComposerStatus('Network error — draft preserved. Try again.', 'error');
  } finally {
    isSending = false;
    updateSendButtonState();
  }
});
