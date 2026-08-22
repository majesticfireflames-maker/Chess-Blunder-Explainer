# Quiet Square (Flask version) - Local Setup

## 1. Install Python packages
Open Command Prompt, cd into this folder, then run:
```
pip install -r requirements.txt
```

## 2. Set up Stockfish
Open app.py and find this near the top:
```python
MANUAL_STOCKFISH_PATH = None
```
Change it to the FULL path of your Stockfish .exe file, including the filename itself, e.g.:
```python
MANUAL_STOCKFISH_PATH = r"C:\Users\CC\Downloads\stockfish-windows-x86-64-avx2\stockfish-windows-x86-64-avx2.exe"
```
(On Mac/Linux with Stockfish installed via brew/apt, you can leave this as None.)

## 3. Set your OpenRouter API key
In the same Command Prompt window, before running the app:
```
set OPENROUTER_API_KEY=your_key_here
```
Get a free key at openrouter.ai if you don't have one.

## 4. Run it
```
python app.py
```
Open your browser to: http://localhost:8080

## What's different from the Replit "quiet square" version
This is a single Flask app - no Node, no monorepo, no separate backend server to juggle.
It recreates the same look and the same core features:
- Sidebar navigation (Review / Notes / Patterns)
- Live board that updates as you click through moves
- Move-by-move navigation
- Structured coaching breakdown per blunder (theme, what was missed, the bigger pattern, a tip)
- Study notes page (saved in your browser via localStorage - no backend needed for this part)

Everything runs from python app.py alone. No separate frontend build step, no second terminal window needed.
