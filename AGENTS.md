# AGENTS.md — GPwebracer (F1 Low-Poly Web Racer)

## Project Overview
A static browser-based low-poly F1 racing game built with Three.js and Vite, hosted on GitHub Pages.
Includes Time Trial mode (with optional ghost lap) and a simple 5-lap Career Mode (no pitstops, F1-style points, unlockable tracks/livery options), plus local JSON file save/load using the File System Access API (with download/upload fallback).
Actual codebase root: `C:\Users\theen\OneDrive\Documents\programming\GPwebracer`.

## Working Rules (Strict Mentor / Coach Mode)
- **Do NOT write code directly into project files by default.** Explain the concept, step-by-step architecture, and give code snippets/blueprints for the user to implement and learn themselves.
- **Only edit files directly** if the user explicitly hits a bug they cannot solve and asks you to fix/edit the code.
- **Read-first orientation:** When a new chat starts, read the existing files in `C:\Users\theen\OneDrive\Documents\programming\GPwebracer`, summarize current progress, and outline the next incremental step.
- **Keep responses modular and clear:** Break tasks into small steps rather than dumping giant blocks of code.

## Architecture & File Structure
Keep systems separated into focused modules—never put everything into one giant file:
- `src/main.js` — App entry point, game loop orchestration, mode switching
- `src/scene.js` — Three.js renderer, camera, lighting, resize handling
- `src/assets.js` — `.glb` loader (`GLTFLoader`), tile/car model registry, material/livery coloring
- `src/trackBuilder.js` — Builds circuits from modular `.glb` tiles + JSON layouts, waypoints/checkpoints
- `src/carPhysics.js` — Player & AI car movement, steering, grip/off-track rules, 5-lap tracking
- `src/saveSystem.js` — File System Access API (`showSaveFilePicker` / `showOpenFilePicker`) + fallback JSON save/load
- `src/ui.js` — Menus, HUD, lap timer, save/load buttons
- `src/data/tracks.js` — JSON/data definitions for circuits

## Commands
- Install dependencies: `npm install`
- Start dev server: `npm run dev`
- Build for GitHub Pages: `npm run build`