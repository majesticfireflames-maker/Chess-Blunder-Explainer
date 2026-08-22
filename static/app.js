// --- Navigation between pages ---
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById('page-' + btn.dataset.page).classList.remove('hidden');
  });
});

// --- Input mode toggle ---
const linkInput = document.getElementById('linkInput');
const pgnInput = document.getElementById('pgnInput');
const modeLinkBtn = document.getElementById('modeLinkBtn');
const modePgnBtn = document.getElementById('modePgnBtn');
const inputHelpText = document.getElementById('inputHelpText');
let mode = 'link';

modeLinkBtn.addEventListener('click', () => {
  mode = 'link';
  modeLinkBtn.classList.add('active');
  modePgnBtn.classList.remove('active');
  linkInput.classList.remove('hidden');
  pgnInput.classList.add('hidden');
  inputHelpText.textContent = 'Public Lichess games work best. No account connection needed.';
});
modePgnBtn.addEventListener('click', () => {
  mode = 'pgn';
  modePgnBtn.classList.add('active');
  modeLinkBtn.classList.remove('active');
  pgnInput.classList.remove('hidden');
  linkInput.classList.add('hidden');
  inputHelpText.textContent = 'PGN is sent to the local server for engine review.';
});

const EXAMPLE_PGN = `[Event "Legal's Mate Trap"]
[Site "?"]
[Date "2026.08.10"]
[Round "1"]
[White "TestWhite"]
[Black "TestBlack"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0`;

document.getElementById('exampleBtn').addEventListener('click', () => {
  modePgnBtn.click();
  pgnInput.value = EXAMPLE_PGN;
  analyzeGame();
});

// --- Board rendering from a FEN string ---
const pieceGlyph = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};

function renderBoard(fen, changedSquares = new Set()) {
  const rows = fen.split(' ')[0].split('/');
  const pieces = {};
  rows.forEach((row, rankIndex) => {
    let fileIndex = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { fileIndex += Number(ch); continue; }
      const square = String.fromCharCode(97 + fileIndex) + (8 - rankIndex);
      pieces[square] = ch;
      fileIndex += 1;
    }
  });

  let html = '<div class="board">';
  for (let i = 0; i < 64; i++) {
    const file = String.fromCharCode(97 + (i % 8));
    const rank = 8 - Math.floor(i / 8);
    const square = file + rank;
    const isLight = (i % 8 + Math.floor(i / 8)) % 2 === 0;
    const piece = pieces[square];
    const isChanged = changedSquares.has(square);
    html += `<div class="square ${isLight ? 'light' : 'dark'} ${isChanged ? 'changed' : ''}">`;
    if (file === 'a') html += `<span class="rank-label">${rank}</span>`;
    if (rank === 1) html += `<span class="file-label">${file}</span>`;
    if (piece) {
      const color = piece === piece.toUpperCase() ? 'white' : 'black';
      html += `<span class="piece ${color}">${pieceGlyph[piece]}</span>`;
    }
    html += '</div>';
  }
  html += '</div>';
  return html;
}

function diffSquares(fenBefore, fenAfter) {
  const parse = (fen) => {
    const rows = fen.split(' ')[0].split('/');
    const map = {};
    rows.forEach((row, rankIndex) => {
      let fileIndex = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) { fileIndex += Number(ch); continue; }
        map[String.fromCharCode(97 + fileIndex) + (8 - rankIndex)] = ch;
        fileIndex += 1;
      }
    });
    return map;
  };
  const before = parse(fenBefore);
  const after = parse(fenAfter);
  const changed = new Set();
  const allSquares = new Set([...Object.keys(before), ...Object.keys(after)]);
  allSquares.forEach(sq => { if (before[sq] !== after[sq]) changed.add(sq); });
  return changed;
}

// --- Main analyze flow ---
let currentData = null;
let currentStep = 0;
let selectedBlunderId = null;

async function analyzeGame() {
  const input = mode === 'link' ? linkInput.value.trim() : pgnInput.value.trim();
  const errorBanner = document.getElementById('errorBanner');
  const loadingCard = document.getElementById('loadingCard');
  const emptyState = document.getElementById('emptyState');
  const resultsView = document.getElementById('resultsView');
  const btn = document.getElementById('analyzeBtn');

  errorBanner.classList.add('hidden');
  resultsView.classList.add('hidden');
  emptyState.classList.add('hidden');

  if (!input) {
    errorBanner.textContent = 'Paste a game link or PGN first.';
    errorBanner.classList.remove('hidden');
    return;
  }

  loadingCard.classList.remove('hidden');
  btn.disabled = true;

  try {
    const res = await fetch('/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game_input: input }),
    });
    const data = await res.json();
    loadingCard.classList.add('hidden');
    btn.disabled = false;

    if (data.error) {
      errorBanner.textContent = data.error;
      errorBanner.classList.remove('hidden');
      return;
    }

    currentData = data;
    currentStep = data.positions.length - 1;
    selectedBlunderId = data.blunders.length ? data.blunders[0].id : null;
    renderResults();
    resultsView.classList.remove('hidden');

  } catch (err) {
    loadingCard.classList.add('hidden');
    btn.disabled = false;
    errorBanner.textContent = "Couldn't reach the server. Make sure app.py is running.";
    errorBanner.classList.remove('hidden');
  }
}

document.getElementById('analyzeBtn').addEventListener('click', analyzeGame);

function selectBlunder(id) {
  selectedBlunderId = id;
  const b = currentData.blunders.find(x => x.id === id);
  if (b) currentStep = b.moveIndex;
  renderResults();
}

function setStep(step) {
  currentStep = Math.max(0, Math.min(currentData.positions.length - 1, step));
  renderResults();
}

function renderResults() {
  const resultsView = document.getElementById('resultsView');
  const data = currentData;

  if (!data.blunders.length) {
    resultsView.innerHTML = `
      <div class="no-blunders">
        <span class="clean-icon">♔</span>
        <h3>A clean, disciplined game.</h3>
        <p>${data.message} That doesn't mean there was nothing to learn — look for the quiet improvements in your move choices.</p>
      </div>`;
    return;
  }

  const selected = data.blunders.find(b => b.id === selectedBlunderId) || data.blunders[0];
  const fen = data.positions[currentStep];
  const changed = currentStep > 0 ? diffSquares(data.positions[currentStep - 1], fen) : new Set();
  const canBack = currentStep > 0;
  const canForward = currentStep < data.positions.length - 1;

  const severityClass = (swing) => swing >= 3 ? 'high' : swing >= 1.8 ? 'medium' : 'soft';

  resultsView.innerHTML = `
    <div class="summary-strip">
      <div class="summary-lead"><div class="eyebrow">Review complete</div><strong>${data.message}</strong></div>
      <div class="summary-stat"><label>Game</label><strong>${data.game.event}</strong><small>${data.game.timeControl}</small></div>
      <div class="summary-stat"><label>Critical moments</label><strong>${String(data.blunders.length).padStart(2,'0')}</strong><small>sorted by move order</small></div>
      <div class="summary-stat"><label>Largest swing</label><strong>−${Math.max(...data.blunders.map(b=>b.evalSwing)).toFixed(1)}</strong><small>pawns lost</small></div>
    </div>

    <div class="workspace-grid">
      <section>
        <div class="section-heading"><h2>See the position</h2><span>${selected.san} · ${selected.player} to move</span></div>
        <div class="board-card">
          <div class="board-wrap">
            ${renderBoard(fen, changed)}
            <div class="board-caption"><span><strong>White</strong> · ${data.game.white}</span><span><strong>Black</strong> · ${data.game.black}</span></div>
          </div>
          <div class="board-controls">
            <div class="control-group">
              <button class="icon-button" ${!canBack ? 'disabled' : ''} onclick="setStep(0)">⏮</button>
              <button class="icon-button" ${!canBack ? 'disabled' : ''} onclick="setStep(currentStep-1)">‹</button>
              <button class="icon-button" ${!canForward ? 'disabled' : ''} onclick="setStep(currentStep+1)">›</button>
              <button class="icon-button" ${!canForward ? 'disabled' : ''} onclick="setStep(currentData.positions.length-1)">⏭</button>
            </div>
            <span class="move-position">position ${currentStep} / ${data.positions.length - 1}</span>
          </div>
          <div class="move-list">
            ${data.moves.map(m => `
              <span class="move-pair">
                <span class="move-number">${m.number}.</span>
                <button class="move-button ${currentStep===m.whiteIndex?'active':''}" onclick="setStep(${m.whiteIndex})">${m.white}</button>
                ${m.black ? `<button class="move-button ${currentStep===m.blackIndex?'active':''}" onclick="setStep(${m.blackIndex})">${m.black}</button>` : ''}
              </span>
            `).join('')}
          </div>
        </div>
      </section>

      <section>
        <div class="section-heading"><h2>Moments to understand</h2></div>
        <div class="blunder-list">
          ${data.blunders.map(b => `
            <button class="blunder-card ${selected.id===b.id?'selected':''}" onclick="selectBlunder(${b.id})">
              <div class="blunder-card-top">
                <div class="blunder-number"><i class="severity-dot ${severityClass(b.evalSwing)}"></i><h3>${b.san}?</h3></div>
                <span class="eval-pill">−${b.evalSwing.toFixed(1)} pawns</span>
              </div>
              <p>${b.summary}</p>
              <span class="theme-tag">${b.theme}</span>
            </button>
          `).join('')}
        </div>

        <article class="detail-card">
          <div class="detail-heading">
            <div><h3>What the position was asking for</h3><small>${selected.san} · ${selected.theme}</small></div>
          </div>
          <div class="coach-read"><span>Coach's read</span><p>${selected.explanation}</p></div>
          <div class="detail-block"><label>What was missed</label><p>${selected.missed}</p></div>
          <div class="detail-block"><label>The bigger pattern</label><p>${selected.summary} This is a <strong>${selected.theme.toLowerCase()}</strong>.</p></div>
          <div class="tip-block"><label>Keep this for next time</label><p>${selected.tip}</p></div>
        </article>
      </section>
    </div>

    <div class="footer-note">
      <span>Analysis is a starting point, not a verdict. Replay the position and make your own candidate moves.</span>
      <span>${data.analysisTimeMs} ms engine review</span>
    </div>
  `;
}

// --- Notes page (localStorage only, no backend needed) ---
function loadNotes() {
  try { return JSON.parse(localStorage.getItem('qs-notes') || '[]'); }
  catch { return []; }
}
function saveNotes(notes) { localStorage.setItem('qs-notes', JSON.stringify(notes)); }

function renderNotes() {
  const notes = loadNotes();
  document.getElementById('notesList').innerHTML = notes.length
    ? notes.map(n => `<article class="note-card"><p>${n}</p></article>`).join('')
    : '<p class="muted">No notes yet — add one after your next review.</p>';
}

document.getElementById('addNoteBtn').addEventListener('click', () => {
  const draft = document.getElementById('noteDraft');
  if (!draft.value.trim()) return;
  const notes = loadNotes();
  notes.unshift(draft.value.trim());
  saveNotes(notes);
  draft.value = '';
  renderNotes();
});

renderNotes();
