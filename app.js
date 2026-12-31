const STORAGE_KEY = 'chesslab_state_v1';

const PIECE_GLYPHS = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟'
};

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const DEMO_PGN = `[Event "Live Rapid"]
[White "mekhiev"]
[Black "Stockfish_Club"]
[WhiteElo "1850"]
[BlackElo "1820"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. b4 Bxb4 5. c3 Ba5 6. d4 exd4 7. O-O d3 8. Qb3 Qf6 9. e5 Qg6 10. Re1 Nge7 11. Ba3 b5 12. Qxb5 Rb8 13. Qa4 Bb6 14. Nbd2 Bb7 15. Ne4 Qf5 16. Bxd3 Qh5 17. Nf6+ gxf6 18. exf6 Rg8 19. Rad1 Qxf3 20. Rxe7+ Nxe7 21. Qxd7+ Kxd7 22. Bf5+ Ke8 23. Bd7+ Kf8 24. Bxe7#`;

const loadState = () => {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {}; }
  catch { return {}; }
};

const saveState = (patch) => {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadState(), ...patch }));
  } catch {}
};

const boardEl = document.getElementById('chessboard');
const movesListEl = document.querySelector('[data-moves-list]');
const breakdownEl = document.querySelector('[data-breakdown]');
const evalBlackEl = document.querySelector('[data-eval-black]');
const evalTextEl = document.querySelector('[data-eval-text]');
const badgeEl = document.querySelector('[data-current-badge]');
const connectedEl = document.querySelector('[data-connected-accounts]');
const gamesListEl = document.querySelector('[data-games-list]');

let state = {
  pgn: DEMO_PGN,
  ply: 0,
  flipped: false,
  accounts: [],
  white: { name: 'mekhiev', rating: '1850' },
  black: { name: 'Stockfish_Club', rating: '1820' },
  ...loadState()
};

let positions = [];
let autoTimer = null;

function materialScore(fenBoard) {
  let score = 0;
  for (const ch of fenBoard) {
    const low = ch.toLowerCase();
    if (!PIECE_VALUES[low]) continue;
    score += ch === low ? -PIECE_VALUES[low] : PIECE_VALUES[low];
  }
  return score;
}

function classifyMove(prevMat, nextMat, san, ply) {
  const delta = ply % 2 === 1 ? nextMat - prevMat : prevMat - nextMat;
  if (san.includes('#')) return { code: '!!', label: 'Бриллиант', cls: 'brilliant' };
  if (delta >= 3 && san.includes('x')) return { code: '!!', label: 'Бриллиант', cls: 'brilliant' };
  if (delta >= 1 || san.includes('+')) return { code: '!', label: 'Сильный', cls: 'great' };
  if (delta <= -3) return { code: '??', label: 'Зевок', cls: 'blunder' };
  if (delta <= -1.5) return { code: '?', label: 'Ошибка', cls: 'mistake' };
  if (delta <= -0.5) return { code: '?!', label: 'Неточность', cls: 'inaccuracy' };
  return { code: '★', label: 'Лучший', cls: 'best' };
}

function parseFenPlacement(fen) {
  const rows = fen.split(' ')[0].split('/');
  const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
  rows.forEach((row, r) => {
    let c = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) {
        c += Number(ch);
      } else {
        const color = ch === ch.toUpperCase() ? 'w' : 'b';
        grid[r][c] = color + ch.toUpperCase();
        c += 1;
      }
    }
  });
  return grid;
}

async function buildPositionsFromPgn(pgn) {
  let ChessCtor = window.Chess;
  if (!ChessCtor) {
    try {
      const mod = await import('https://cdn.jsdelivr.net/npm/chess.js@1.0.0-beta.8/dist/esm/chess.js');
      ChessCtor = mod.Chess;
    } catch {}
  }

  if (!ChessCtor) {
    return [{ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', san: 'Старт', evalCp: 0, tag: null }];
  }

  const game = new ChessCtor();
  try {
    game.loadPgn(pgn);
  } catch {
    game.reset();
  }

  const headers = game.header ? game.header() : {};
  if (headers.White) state.white = { name: headers.White, rating: headers.WhiteElo || '—' };
  if (headers.Black) state.black = { name: headers.Black, rating: headers.BlackElo || '—' };

  const history = game.history({ verbose: true });
  const replay = new ChessCtor();
  const list = [{ fen: replay.fen(), san: 'Старт', evalCp: 0, tag: null, lastMove: null }];

  let prevMat = 0;
  history.forEach((m, idx) => {
    replay.move(m);
    const fen = replay.fen();
    const mat = materialScore(fen.split(' ')[0]);
    const tag = classifyMove(prevMat, mat, m.san, idx + 1);
    prevMat = mat;
    list.push({
      fen,
      san: m.san,
      evalCp: mat * 100,
      tag,
      lastMove: [m.from, m.to]
    });
  });

  return list;
}

function squareToCoords(sq) {
  const file = sq.charCodeAt(0) - 97;
  const rank = 8 - Number(sq[1]);
  return [rank, file];
}

function renderBoard() {
  const frame = positions[state.ply] || positions[0];
  if (!frame) return;

  const grid = parseFenPlacement(frame.fen);
  const lastCoords = frame.lastMove ? frame.lastMove.map(squareToCoords) : [];
  const destCoord = lastCoords[1] || null;

  boardEl.innerHTML = '';
  for (let vr = 0; vr < 8; vr++) {
    for (let vc = 0; vc < 8; vc++) {
      const r = state.flipped ? 7 - vr : vr;
      const c = state.flipped ? 7 - vc : vc;
      const sq = document.createElement('div');
      const isLight = (r + c) % 2 === 0;
      sq.className = `square ${isLight ? 'light' : 'dark'}`;

      const isLast = lastCoords.some(([lr, lc]) => lr === r && lc === c);
      if (isLast) sq.classList.add('last-move');

      const piece = grid[r][c];
      if (piece) sq.textContent = PIECE_GLYPHS[piece] || '';

      if (destCoord && destCoord[0] === r && destCoord[1] === c && frame.tag) {
        const tag = document.createElement('span');
        tag.className = `move-tag tag--${frame.tag.cls}`;
        tag.textContent = frame.tag.code;
        tag.title = frame.tag.label;
        sq.appendChild(tag);
      }

      boardEl.appendChild(sq);
    }
  }

  const clamped = Math.max(-10, Math.min(10, frame.evalCp / 100));
  const whitePct = ((clamped + 10) / 20) * 100;
  evalBlackEl.style.height = `${100 - whitePct}%`;
  evalTextEl.textContent = `${clamped > 0 ? '+' : ''}${clamped.toFixed(1)}`;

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
  positions.slice(1).forEach((p) => {
    if (p.tag && counts[p.tag.code] !== undefined) counts[p.tag.code] += 1;
  });

  breakdownEl.innerHTML = Object.entries(counts)
    .map(([code, n]) => `<li><span>${code}</span><strong>${n}</strong></li>`)
    .join('');
}

function renderMovesList() {
  movesListEl.innerHTML = positions
    .slice(1)
    .map((p, i) => `<li data-ply="${i + 1}">${p.san} ${p.tag ? `<b>${p.tag.code}</b>` : ''}</li>`)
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
    .map((acc, i) => `<span class="chip">${acc.platform}: ${acc.username}<button type="button" data-del="${i}">×</button></span>`)
    .join('');

  connectedEl.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.accounts.splice(Number(btn.dataset.del), 1);
      saveState({ accounts: state.accounts });
      renderAccounts();
    });
  });
}

async function fetchGames(platform, username) {
  gamesListEl.innerHTML = '<span class="muted small">Загрузка партий...</span>';
  try {
    let items = [];
    if (platform === 'lichess') {
      const res = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(username)}?max=8&pgnInJson=true`, {
        headers: { Accept: 'application/x-ndjson' }
      });
      if (!res.ok) throw new Error('Lichess error');
      const text = await res.text();
      items = text.trim().split('\n').filter(Boolean).map((line) => {
        const g = JSON.parse(line);
        return {
          title: `${g.players?.white?.user?.name || 'White'} vs ${g.players?.black?.user?.name || 'Black'}`,
          meta: g.speed || 'blitz',
          pgn: g.pgn || ''
        };
      }).filter((x) => x.pgn);
    } else {
      const archRes = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games/archives`);
      if (!archRes.ok) throw new Error('Chess.com error');
      const { archives } = await archRes.json();
      const lastUrl = archives[archives.length - 1];
      if (!lastUrl) throw new Error('No archives');
      const gRes = await fetch(lastUrl);
      const { games } = await gRes.json();
      items = games.slice(-8).reverse().map((g) => ({
        title: `${g.white.username} vs ${g.black.username}`,
        meta: g.time_class || 'rapid',
        pgn: g.pgn || ''
      })).filter((x) => x.pgn);
    }

    if (!items.length) {
      gamesListEl.innerHTML = '<span class="muted small">Партии с PGN не найдены.</span>';
      return;
    }

    gamesListEl.innerHTML = items
      .map((item, idx) => `<div class="game-item" data-g="${idx}"><span>${item.title}</span><span class="muted">${item.meta}</span></div>`)
      .join('');

    gamesListEl.querySelectorAll('[data-g]').forEach((el) => {
      el.addEventListener('click', async () => {
        const chosen = items[Number(el.dataset.g)];
        state.pgn = chosen.pgn;
        state.ply = 0;
        document.getElementById('pgn-input').value = chosen.pgn;
        saveState({ pgn: state.pgn, ply: 0 });
        positions = await buildPositionsFromPgn(state.pgn);
        renderMovesList();
        renderBoard();
      });
    });
  } catch {
    gamesListEl.innerHTML = '<span class="muted small">Не удалось загрузить партии (проверь никнейм или CORS/сеть).</span>';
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
        }, 700);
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

document.getElementById('load-pgn-btn').addEventListener('click', async () => {
  const raw = document.getElementById('pgn-input').value.trim();
  if (!raw) return;
  state.pgn = raw;
  state.ply = 0;
  saveState({ pgn: state.pgn, ply: 0 });
  positions = await buildPositionsFromPgn(state.pgn);
  renderMovesList();
  renderBoard();
});

document.getElementById('load-demo-btn').addEventListener('click', async () => {
  state.pgn = DEMO_PGN;
  state.ply = 0;
  document.getElementById('pgn-input').value = DEMO_PGN;
  saveState({ pgn: state.pgn, ply: 0 });
  positions = await buildPositionsFromPgn(state.pgn);
  renderMovesList();
  renderBoard();
});

document.querySelectorAll('[data-tab]').forEach((link) => {
  link.addEventListener('click', () => {
    const tab = link.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((el) => el.classList.toggle('is-active', el.dataset.tab === tab));
  });
});

(async function init() {
  document.getElementById('pgn-input').value = state.pgn;
  renderAccounts();
  positions = await buildPositionsFromPgn(state.pgn);
  state.ply = Math.min(state.ply, positions.length - 1);
  renderMovesList();
  renderBoard();
})();

renderTicker();
setInterval(renderTicker, 5000);
