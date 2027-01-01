const STORAGE_KEY = 'chesslab_v2';

const GLYPHS = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟'
};

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

const DEMO_PGN = `[Event "Opera Game"]
[White "Morphy, Paul"]
[Black " Allies"]
[WhiteElo "2600"]
[BlackElo "2100"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#`;

const loadState = () => {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {}; }
  catch { return {}; }
};

const saveState = (patch) => {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadState(), ...patch })); }
  catch {}
};

const boardEl = document.getElementById('chessboard');
const movesListEl = document.querySelector('[data-moves-list]');
const breakdownEl = document.querySelector('[data-breakdown]');
const evalBlackEl = document.querySelector('[data-eval-black]');
const evalTextEl = document.querySelector('[data-eval-text]');
const badgeEl = document.querySelector('[data-current-badge]');
const statusEl = document.querySelector('[data-status]');
const accWhiteEl = document.querySelector('[data-acc-white]');
const accBlackEl = document.querySelector('[data-acc-black]');
const connectedEl = document.querySelector('[data-connected-accounts]');
const gamesListEl = document.querySelector('[data-games-list]');

let state = {
  pgn: DEMO_PGN,
  ply: 0,
  flipped: false,
  accounts: [],
  white: { name: 'Morphy, Paul', rating: '2600' },
  black: { name: 'Allies', rating: '2100' },
  ...loadState()
};

let positions = [];
let autoTimer = null;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function initialBoard() {
  return [
    ['bR','bN','bB','bQ','bK','bB','bN','bR'],
    ['bP','bP','bP','bP','bP','bP','bP','bP'],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    ['wP','wP','wP','wP','wP','wP','wP','wP'],
    ['wR','wN','wB','wQ','wK','wB','wN','wR']
  ];
}

function cloneBoard(b) {
  return b.map((row) => row.slice());
}

function evaluateBoard(board) {
  let cp = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const color = piece[0];
      const type = piece[1].toLowerCase();
      const base = VALUES[type] || 0;
      const centerBonus = (r >= 2 && r <= 5 && c >= 2 && c <= 5) ? 18 : 0;
      cp += color === 'w' ? base + centerBonus : -(base + centerBonus);
    }
  }
  return cp;
}

function parseHeaders(pgn) {
  const get = (key) => {
    const m = pgn.match(new RegExp(`\\[${key}\\s+"([^"]*)"\\]`, 'i'));
    return m ? m[1] : '';
  };
  state.white = { name: get('White') || 'Белые', rating: get('WhiteElo') || '—' };
  state.black = { name: get('Black') || 'Чёрные', rating: get('BlackElo') || '—' };
}

function tokenizeSans(pgn) {
  const body = pgn
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, ' ');
  return body.trim().split(/\s+/).filter(Boolean);
}

function fileToCol(f) { return f.charCodeAt(0) - 97; }
function rankToRow(r) { return 8 - Number(r); }

function pathClear(board, r1, c1, r2, c2) {
  const dr = Math.sign(r2 - r1);
  const dc = Math.sign(c2 - c1);
  let r = r1 + dr;
  let c = c1 + dc;
  while (r !== r2 || c !== c2) {
    if (board[r][c]) return false;
    r += dr;
    c += dc;
  }
  return true;
}

function applySanApprox(board, san, turn) {
  const clean = san.replace(/[+#?!]+$/g, '');
  const next = cloneBoard(board);
  const backRow = turn === 'w' ? 7 : 0;

  if (clean === 'O-O' || clean === '0-0') {
    next[backRow][6] = turn + 'K';
    next[backRow][5] = turn + 'R';
    next[backRow][4] = null;
    next[backRow][7] = null;
    return { next, lastMove: [[backRow, 4], [backRow, 6]], captured: false };
  }
  if (clean === 'O-O-O' || clean === '0-0-0') {
    next[backRow][2] = turn + 'K';
    next[backRow][3] = turn + 'R';
    next[backRow][4] = null;
    next[backRow][0] = null;
    return { next, lastMove: [[backRow, 4], [backRow, 2]], captured: false };
  }

  const promoMatch = clean.match(/=([QRBN])$/i);
  const promo = promoMatch ? promoMatch[1].toUpperCase() : null;
  const noPromo = clean.replace(/=[QRBN]$/i, '');

  const destMatch = noPromo.match(/([a-h])([1-8])$/);
  if (!destMatch) return null;
  const tr = rankToRow(destMatch[2]);
  const tc = fileToCol(destMatch[1]);

  const isCapture = noPromo.includes('x');
  const pieceChar = /^[KQRBN]/.test(noPromo) ? noPromo[0] : 'P';
  const hint = noPromo.slice(pieceChar === 'P' ? 0 : 1, -2).replace('x', '');

  let hintFile = null;
  let hintRank = null;
  for (const ch of hint) {
    if (/[a-h]/.test(ch)) hintFile = fileToCol(ch);
    if (/[1-8]/.test(ch)) hintRank = rankToRow(ch);
  }

  const candidates = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = next[r][c];
      if (!p || p[0] !== turn || p[1] !== pieceChar) continue;
      if (hintFile !== null && c !== hintFile) continue;
      if (hintRank !== null && r !== hintRank) continue;

      const dr = tr - r;
      const dc = tc - c;
      if (pieceChar === 'P') {
        const dir = turn === 'w' ? -1 : 1;
        if (!isCapture && dc === 0 && (dr === dir || (r === (turn === 'w' ? 6 : 1) && dr === 2 * dir && !next[r + dir][c]))) {
          candidates.push([r, c]);
        }
        if (isCapture && Math.abs(dc) === 1 && dr === dir) {
          candidates.push([r, c]);
        }
      } else if (pieceChar === 'N') {
        if ((Math.abs(dr) === 2 && Math.abs(dc) === 1) || (Math.abs(dr) === 1 && Math.abs(dc) === 2)) {
          candidates.push([r, c]);
        }
      } else if (pieceChar === 'B') {
        if (Math.abs(dr) === Math.abs(dc) && pathClear(next, r, c, tr, tc)) candidates.push([r, c]);
      } else if (pieceChar === 'R') {
        if ((dr === 0 || dc === 0) && pathClear(next, r, c, tr, tc)) candidates.push([r, c]);
      } else if (pieceChar === 'Q') {
        if ((dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc)) && pathClear(next, r, c, tr, tc)) {
          candidates.push([r, c]);
        }
      } else if (pieceChar === 'K') {
        if (Math.max(Math.abs(dr), Math.abs(dc)) === 1) candidates.push([r, c]);
      }
    }
  }

  const from = candidates[0];
  if (!from) return null;

  const moving = promo ? (turn + promo) : next[from[0]][from[1]];
  const captured = Boolean(next[tr][tc]) || (pieceChar === 'P' && isCapture);
  next[tr][tc] = moving;
  next[from[0]][from[1]] = null;

  if (pieceChar === 'P' && isCapture && !captured) {
    const epRow = turn === 'w' ? tr + 1 : tr - 1;
    next[epRow][tc] = null;
  }

  return { next, lastMove: [from, [tr, tc]], captured };
}

function classifyMove(prevCp, nextCp, san, turn, captured) {
  const delta = turn === 'w' ? (nextCp - prevCp) : (prevCp - nextCp);
  if (san.includes('#')) return { code: '!!', label: 'Мат', cls: 'brilliant', loss: 0 };
  if (captured && delta >= 120) return { code: '!!', label: 'Бриллиант', cls: 'brilliant', loss: 0 };
  if (delta >= 60 || san.includes('+')) return { code: '!', label: 'Сильный', cls: 'great', loss: 0 };
  if (delta <= -300) return { code: '??', label: 'Зевок', cls: 'blunder', loss: Math.min(100, Math.abs(delta) / 10) };
  if (delta <= -150) return { code: '?', label: 'Ошибка', cls: 'mistake', loss: Math.min(60, Math.abs(delta) / 12) };
  if (delta <= -60) return { code: '?!', label: 'Неточность', cls: 'inaccuracy', loss: Math.min(30, Math.abs(delta) / 15) };
  return { code: '★', label: 'Точный', cls: 'best', loss: Math.max(0, -delta / 30) };
}

function analyzePgn(pgn) {
  parseHeaders(pgn);
  const sans = tokenizeSans(pgn);
  let board = initialBoard();
  let prevCp = evaluateBoard(board);

  const frames = [{ board: cloneBoard(board), san: 'Старт', cp: prevCp, tag: null, lastMove: null, turn: null }];
  let wLoss = 0, wMoves = 0, bLoss = 0, bMoves = 0;

  sans.forEach((san, idx) => {
    const turn = idx % 2 === 0 ? 'w' : 'b';
    const res = applySanApprox(board, san, turn);
    if (!res) return;
    board = res.next;
    const cp = evaluateBoard(board);
    const tag = classifyMove(prevCp, cp, san, turn, res.captured);

    if (turn === 'w') { wLoss += tag.loss; wMoves += 1; }
    else { bLoss += tag.loss; bMoves += 1; }

    prevCp = cp;
    frames.push({ board: cloneBoard(board), san, cp, tag, lastMove: res.lastMove, turn });
  });

  const wAcc = wMoves ? Math.max(10, Math.min(100, 100 - wLoss / wMoves)).toFixed(1) + '%' : '—';
  const bAcc = bMoves ? Math.max(10, Math.min(100, 100 - bLoss / bMoves)).toFixed(1) + '%' : '—';

  accWhiteEl.textContent = wAcc;
  accBlackEl.textContent = bAcc;
  setStatus(`Разобрано ходов: ${frames.length - 1}`);
  return frames;
}

function renderBoard() {
  const frame = positions[state.ply] || positions[0];
  if (!frame) return;

  const dest = frame.lastMove ? frame.lastMove[1] : null;
  boardEl.innerHTML = '';

  for (let vr = 0; vr < 8; vr++) {
    for (let vc = 0; vc < 8; vc++) {
      const r = state.flipped ? 7 - vr : vr;
      const c = state.flipped ? 7 - vc : vc;
      const sq = document.createElement('div');
      sq.className = `square ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;

      if (frame.lastMove && frame.lastMove.some(([lr, lc]) => lr === r && lc === c)) {
        sq.classList.add('last-move');
      }

      const piece = frame.board[r][c];
      if (piece) sq.textContent = GLYPHS[piece] || '';

      if (dest && dest[0] === r && dest[1] === c && frame.tag) {
        const tag = document.createElement('span');
        tag.className = `move-tag tag--${frame.tag.cls}`;
        tag.textContent = frame.tag.code;
        sq.appendChild(tag);
      }
      boardEl.appendChild(sq);
    }
  }

  const pawns = Math.max(-10, Math.min(10, frame.cp / 100));
  const whitePct = ((pawns + 10) / 20) * 100;
  evalBlackEl.style.height = `${100 - whitePct}%`;
  evalTextEl.textContent = `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;

  badgeEl.textContent = frame.tag ? `${frame.tag.code} ${frame.tag.label}` : 'СТАРТ';
  badgeEl.className = `badge ${frame.tag ? `badge--${frame.tag.cls}` : ''}`;

  document.querySelector('[data-white-player]').textContent = state.white.name;
  document.querySelector('[data-white-rating]').textContent = state.white.rating;
  document.querySelector('[data-black-player]').textContent = state.black.name;
  document.querySelector('[data-black-rating]').textContent = state.black.rating;

  [...movesListEl.children].forEach((li, i) => li.classList.toggle('is-active', i === state.ply - 1));
  renderBreakdown();
}

function renderBreakdown() {
  const counts = { '!!': 0, '!': 0, '★': 0, '?!': 0, '?': 0, '??': 0 };
  positions.slice(1).forEach((f) => {
    if (f.tag && counts[f.tag.code] !== undefined) counts[f.tag.code] += 1;
  });
  breakdownEl.innerHTML = Object.entries(counts)
    .map(([k, v]) => `<li><span>${k}</span><strong>${v}</strong></li>`)
    .join('');
}

function renderMoves() {
  movesListEl.innerHTML = positions
    .slice(1)
    .map((f, i) => `<li data-ply="${i + 1}">${f.san} ${f.tag ? `<b>${f.tag.code}</b>` : ''}</li>`)
    .join('');
  movesListEl.querySelectorAll('li').forEach((li) => {
    li.addEventListener('click', () => {
      state.ply = Number(li.dataset.ply);
      saveState({ ply: state.ply });
      renderBoard();
    });
  });
}

function renderAccounts() {
  connectedEl.innerHTML = state.accounts
    .map((a, i) => `<span class="chip" data-load="${i}">${a.platform}: ${a.username}<button type="button" data-del="${i}">×</button></span>`)
    .join('');

  connectedEl.querySelectorAll('[data-load]').forEach((chip) => {
    chip.addEventListener('click', (e) => {
      if (e.target.dataset.del !== undefined) return;
      const a = state.accounts[Number(chip.dataset.load)];
      fetchGames(a.platform, a.username);
    });
  });

  connectedEl.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.accounts.splice(Number(btn.dataset.del), 1);
      saveState({ accounts: state.accounts });
      renderAccounts();
    });
  });
}

async function fetchGames(platform, username) {
  gamesListEl.innerHTML = '<span class="muted">Загрузка партий...</span>';
  try {
    let games = [];
    if (platform === 'lichess') {
      const res = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(username)}?max=8&pgnInJson=true`, {
        headers: { Accept: 'application/x-ndjson' }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const txt = await res.text();
      games = txt.trim().split('\n').filter(Boolean).map((line) => {
        const g = JSON.parse(line);
        return {
          title: `${g.players?.white?.user?.name || 'White'} vs ${g.players?.black?.user?.name || 'Black'}`,
          meta: g.speed || 'game',
          pgn: g.pgn || ''
        };
      }).filter((x) => x.pgn);
    } else {
      const cleanUser = username.toLowerCase();
      const archRes = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`);
      if (!archRes.ok) throw new Error(`HTTP ${archRes.status}`);
      const { archives } = await archRes.json();
      const url = archives?.[archives.length - 1];
      if (!url) throw new Error('Нет архивов');
      const gRes = await fetch(url);
      if (!gRes.ok) throw new Error(`HTTP ${gRes.status}`);
      const data = await gRes.json();
      games = (data.games || []).slice(-8).reverse().map((g) => ({
        title: `${g.white.username} vs ${g.black.username}`,
        meta: g.time_class || 'game',
        pgn: g.pgn || ''
      })).filter((x) => x.pgn);
    }

    if (!games.length) {
      gamesListEl.innerHTML = '<span class="muted">Партии с PGN не найдены.</span>';
      return;
    }

    gamesListEl.innerHTML = games
      .map((g, i) => `<div class="game-item" data-i="${i}"><span>${g.title}</span><span class="muted">${g.meta}</span></div>`)
      .join('');

    gamesListEl.querySelectorAll('[data-i]').forEach((el) => {
      el.addEventListener('click', () => {
        const g = games[Number(el.dataset.i)];
        state.pgn = g.pgn;
        state.ply = 0;
        document.getElementById('pgn-input').value = g.pgn;
        saveState({ pgn: state.pgn, ply: 0 });
        positions = analyzePgn(state.pgn);
        renderMoves();
        renderBoard();
      });
    });
  } catch (err) {
    gamesListEl.innerHTML = `<span class="muted">Ошибка загрузки: ${err.message || 'проверь никнейм'}</span>`;
  }
}

document.querySelectorAll('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const act = btn.dataset.action;
    if (act === 'first') state.ply = 0;
    if (act === 'prev') state.ply = Math.max(0, state.ply - 1);
    if (act === 'next') state.ply = Math.min(positions.length - 1, state.ply + 1);
    if (act === 'last') state.ply = positions.length - 1;
    if (act === 'flip') state.flipped = !state.flipped;
    if (act === 'auto') {
      if (autoTimer) {
        clearInterval(autoTimer);
        autoTimer = null;
        btn.textContent = '▶';
      } else {
        btn.textContent = '❚❚';
        autoTimer = setInterval(() => {
          if (state.ply >= positions.length - 1) {
            clearInterval(autoTimer);
            autoTimer = null;
            btn.textContent = '▶';
            return;
          }
          state.ply += 1;
          renderBoard();
        }, 650);
      }
    }
    saveState({ ply: state.ply, flipped: state.flipped });
    renderBoard();
  });
});

document.getElementById('connect-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const platform = document.getElementById('platform-select').value;
  const username = document.getElementById('username-input').value.trim();
  if (!username) return;
  if (!state.accounts.some((a) => a.platform === platform && a.username.toLowerCase() === username.toLowerCase())) {
    state.accounts.push({ platform, username });
    saveState({ accounts: state.accounts });
    renderAccounts();
  }
  fetchGames(platform, username);
});

document.getElementById('load-pgn-btn').addEventListener('click', () => {
  const raw = document.getElementById('pgn-input').value.trim();
  if (!raw) return;
  state.pgn = raw;
  state.ply = 0;
  saveState({ pgn: state.pgn, ply: 0 });
  positions = analyzePgn(state.pgn);
  renderMoves();
  renderBoard();
});

document.getElementById('load-demo-btn').addEventListener('click', () => {
  state.pgn = DEMO_PGN;
  state.ply = 0;
  document.getElementById('pgn-input').value = DEMO_PGN;
  saveState({ pgn: state.pgn, ply: 0 });
  positions = analyzePgn(state.pgn);
  renderMoves();
  renderBoard();
});

document.querySelectorAll('[data-tab]').forEach((el) => {
  el.addEventListener('click', () => {
    const tab = el.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('is-active', x.dataset.tab === tab));
  });
});

document.getElementById('pgn-input').value = state.pgn;
renderAccounts();
positions = analyzePgn(state.pgn);
state.ply = Math.min(state.ply, positions.length - 1);
renderMoves();
renderBoard();
