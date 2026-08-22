import os
import re
import io
import json
import shutil
import time
import chess
import chess.engine
import chess.pgn
import requests
from flask import Flask, render_template, request, jsonify
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

app = Flask(__name__)

# --- OpenRouter setup ---
OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct"

# --- Stockfish setup ---
MANUAL_STOCKFISH_PATH = r'C:\Users\CC\Downloads\stockfish\stockfish-windows-x86-64.exe'

# Use manual path if set, otherwise try to find on PATH
if MANUAL_STOCKFISH_PATH:
    STOCKFISH_PATH = MANUAL_STOCKFISH_PATH
else:
    STOCKFISH_PATH = shutil.which('stockfish')

if not STOCKFISH_PATH or not os.path.isfile(STOCKFISH_PATH):
    raise RuntimeError(
        "Stockfish executable not found. Either install it so it's on your system PATH, "
        "or set MANUAL_STOCKFISH_PATH above to the exact full path of the .exe file."
    )

BLUNDER_THRESHOLD = 150   # centipawns (1.5 pawns) - swings bigger than this count as a blunder
MAX_BLUNDERS_TO_SHOW = 5
ANALYSIS_DEPTH_TIME = 0.4  # seconds per move


def fetch_pgn_from_lichess(url_or_id):
    match = re.search(r"lichess\.org/([a-zA-Z0-9]{8})", url_or_id)
    game_id = match.group(1) if match else url_or_id.strip()
    pgn_url = f"https://lichess.org/game/export/{game_id}?evals=0&clocks=0"
    resp = requests.get(pgn_url, headers={"Accept": "application/x-chess-pgn"}, timeout=10)
    resp.raise_for_status()
    return resp.text


def parse_pgn(pgn_text):
    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if game is None:
        raise ValueError("Could not parse this PGN. Check the game link or pasted text.")
    return game


def analyze_game(game):
    """Walk the whole game once: build move list, FEN-per-position, and find blunders."""
    board = game.board()
    headers = game.headers

    positions = [board.fen()]   # positions[0] = starting position
    moves_raw = []               # flat list of {index, san, player}
    blunders = []

    with chess.engine.SimpleEngine.popen_uci(STOCKFISH_PATH) as engine:
        half_move_index = 0

        for move in game.mainline_moves():
            half_move_index += 1
            mover_is_white = board.turn

            info_before = engine.analyse(board, chess.engine.Limit(time=ANALYSIS_DEPTH_TIME))
            score_before = info_before["score"].white().score(mate_score=10000)
            fen_before = board.fen()

            san_move = board.san(move)
            board.push(move)
            positions.append(board.fen())

            moves_raw.append({
                "index": half_move_index,
                "san": san_move,
                "player": "White" if mover_is_white else "Black",
            })

            info_after = engine.analyse(board, chess.engine.Limit(time=ANALYSIS_DEPTH_TIME))
            score_after = info_after["score"].white().score(mate_score=10000)

            if score_before is not None and score_after is not None:
                swing = (score_after - score_before) if mover_is_white else (score_before - score_after)
                if swing <= -BLUNDER_THRESHOLD:
                    blunders.append({
                        "id": len(blunders) + 1,
                        "moveIndex": half_move_index,
                        "moveNumber": (half_move_index + 1) // 2,
                        "san": san_move,
                        "player": "White" if mover_is_white else "Black",
                        "fenBefore": fen_before,
                        "fenAfter": board.fen(),
                        "evalSwing": round(abs(swing) / 100, 1),
                    })

    # Group half-moves into full move pairs for the move list UI
    moves = []
    i = 0
    while i < len(moves_raw):
        white_move = moves_raw[i]
        black_move = moves_raw[i + 1] if i + 1 < len(moves_raw) else None
        moves.append({
            "number": (i // 2) + 1,
            "white": white_move["san"],
            "whiteIndex": white_move["index"],
            "black": black_move["san"] if black_move else "",
            "blackIndex": black_move["index"] if black_move else white_move["index"],
        })
        i += 2

    blunders.sort(key=lambda b: -b["evalSwing"])
    blunders = blunders[:MAX_BLUNDERS_TO_SHOW]
    blunders.sort(key=lambda b: b["moveIndex"])  # chronological order for display

    game_info = {
        "event": headers.get("Event", "Casual game"),
        "white": headers.get("White", "White"),
        "black": headers.get("Black", "Black"),
        "timeControl": headers.get("TimeControl", "—"),
    }

    return game_info, moves, positions, blunders


def explain_blunder(blunder, player_rating_context="a club player around 1200 rating"):
    """Ask the model for a structured coaching breakdown, returned as JSON."""
    prompt = f"""A chess player playing as {blunder['player']} just played {blunder['san']} \
(move {blunder['moveNumber']}), a serious mistake - the evaluation swung against them by {blunder['evalSwing']} pawns.

Position before (FEN): {blunder['fenBefore']}
Position after (FEN): {blunder['fenAfter']}

Explain this to {player_rating_context}. Respond with ONLY valid JSON, no markdown fences, no extra text, in exactly this shape:
{{
  "theme": "short 2-4 word tactical/strategic theme, e.g. 'Hanging piece' or 'Missed fork'",
  "missed": "one sentence on what they likely missed",
  "summary": "one sentence describing the bigger pattern behind this kind of mistake",
  "tip": "one short, actionable tip for spotting this in future games",
  "explanation": "a friendly 2-3 sentence coach's read of the position, plain English, no jargon dumps"
}}"""

    fallback = {
        "theme": "Evaluation swing",
        "missed": "A tactical detail in this position.",
        "summary": "This kind of moment is worth a second look.",
        "tip": "Pause before forcing moves and check what's undefended.",
        "explanation": "(AI explanation unavailable right now - check your OPENROUTER_API_KEY.)",
    }

    if not OPENROUTER_API_KEY:
        return fallback

    try:
        headers = {
            "Authorization": f"Bearer {OPENROUTER_API_KEY}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": OPENROUTER_MODEL,
            "messages": [{"role": "user", "content": prompt}],
            "max_tokens": 400,
        }
        resp = requests.post(OPENROUTER_URL, headers=headers, json=payload, timeout=30)
        resp.raise_for_status()
        text = resp.json()["choices"][0]["message"]["content"].strip()
        text = re.sub(r"^```json\s*|\s*```$", "", text.strip())
        parsed = json.loads(text)
        for key in fallback:
            if key not in parsed:
                parsed[key] = fallback[key]
        return parsed
    except Exception:
        return fallback


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/analyze", methods=["POST"])
def analyze():
    data = request.get_json()
    game_input = (data.get("game_input") or "").strip()

    if not game_input:
        return jsonify({"error": "Please paste a Lichess game link or PGN text."}), 400

    start_time = time.time()
    try:
        if "lichess.org" in game_input:
            pgn_text = fetch_pgn_from_lichess(game_input)
        else:
            pgn_text = game_input

        game = parse_pgn(pgn_text)
        game_info, moves, positions, blunders = analyze_game(game)

        for b in blunders:
            b.update(explain_blunder(b))

        analysis_time_ms = int((time.time() - start_time) * 1000)

        message = (
            "No major blunders found - nicely played."
            if not blunders
            else f"Found {len(blunders)} moment{'s' if len(blunders) != 1 else ''} worth a second look."
        )

        return jsonify({
            "game": game_info,
            "moves": moves,
            "positions": positions,
            "blunders": blunders,
            "message": message,
            "analysisTimeMs": analysis_time_ms,
        })

    except requests.exceptions.RequestException:
        return jsonify({"error": "Could not fetch that game. Check the Lichess link is correct and public."}), 400
    except Exception as e:
        return jsonify({"error": f"Something went wrong: {str(e)}"}), 500


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8080, debug=True)