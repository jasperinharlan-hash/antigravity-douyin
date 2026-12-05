#!/usr/bin/env node
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..');
const STATE_DIR = process.env.DOUYIN_STATE_DIR || path.join(SKILL_ROOT, 'state');
const FRAMES_DIR = path.join(STATE_DIR, 'frames');
const STORYBOARDS_DIR = path.join(STATE_DIR, 'storyboards');
const AUDIO_DIR = path.join(STATE_DIR, 'audio');
const NOTES_FILE = path.join(STATE_DIR, 'notes.md');
const WHISPER_HELPER = path.join(__dirname, 'transcribe_whisper.py');

function resolveUpstreamRoot() {
  const candidates = [
    process.env.DOUYIN_UPSTREAM_ROOT,
    path.join(SKILL_ROOT, 'vendor', 'dsh-douyin-agent'),
    path.join(os.homedir(), 'Developer', 'dsh-douyin-agent'),
    path.resolve(SKILL_ROOT, '..', 'dsh-douyin-agent'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'core.mjs'))) return path.resolve(dir);
  }
  return path.join(SKILL_ROOT, 'vendor', 'dsh-douyin-agent');
}

const UPSTREAM_ROOT = resolveUpstreamRoot();

const MAX_FRAMES_KEEP = 60;
const MAX_STORYBOARDS_KEEP = 30;

// Isolate all upstream paths strictly under SKILL_ROOT/state BEFORE importing core.mjs.
process.env.DOUYIN_STATE_DIR = STATE_DIR;
process.env.DOUYIN_RUNTIME_LOCATION_FILE = path.join(STATE_DIR, 'runtime-location.json');
process.env.DOUYIN_MEDIA_ENV_FILE = path.join(STATE_DIR, 'media.env');
process.env.DOUYIN_MEDIA_SETTINGS_FILE = path.join(STATE_DIR, 'media-settings.json');
if (!process.env.DOUYIN_MEDIA_PYTHON && existsSync('C:\\python\\python.exe')) {
  process.env.DOUYIN_MEDIA_PYTHON = 'C:\\python\\python.exe';
}

mkdirSync(STATE_DIR, { recursive: true });
mkdirSync(FRAMES_DIR, { recursive: true });
mkdirSync(STORYBOARDS_DIR, { recursive: true });
mkdirSync(AUDIO_DIR, { recursive: true });

function parseCliArgs(argv) {
  let outFile = null;
  let whisperModel = null;
  let scrollSteps = 0;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' && i + 1 < argv.length) {
      outFile = argv[++i];
    } else if (arg.startsWith('--out=')) {
      outFile = arg.slice(6);
    } else if (arg === '--model' && i + 1 < argv.length) {
      whisperModel = argv[++i];
    } else if (arg.startsWith('--model=')) {
      whisperModel = arg.slice(8);
    } else if (arg === '--scroll' && i + 1 < argv.length) {
      scrollSteps = Number(argv[++i]) || 0;
    } else if (arg.startsWith('--scroll=')) {
      scrollSteps = Number(arg.slice(9)) || 0;
    } else {
      positional.push(arg);
    }
  }
  return { outFile, whisperModel, scrollSteps, positional };
}

function emitOutput(payload, outFile) {
  const text = JSON.stringify(payload, null, 2);
  if (outFile) {
    const target = path.resolve(outFile);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text + '\n', 'utf8');
  }
  process.stdout.write(Buffer.from(text + '\n', 'utf8'));
}

function printHelp() {
  console.log(`antigravity-douyin CLI (Dual-adapted for Antigravity & Codex)

Usage:
  node douyin_ag.mjs <command> [args...] [--out <file>] [--model <whisperModel>] [--scroll <n>]

Commands:
  doctor                        Check Node, Edge, playwright-core, Whisper & engine load (no browser launch)
  open | login                  Open Douyin in dedicated Microsoft Edge for manual login/browsing
  status                        Read current page state, video metadata, and login/CAPTCHA status
  search <query>                Search Douyin for <query> and list visible results
  video <index-or-url>          Open a search result by 0-based index or a public Douyin video URL
  next | previous               Switch to next or previous video
  play | pause                  Play or pause current video
  watch [count] [seconds]       Watch 1-10 feed videos sequentially (default 3 videos, 3s observe each)
  observe [seconds]             Sample video (1-10s, default 3s), stitch numbered storyboard + save cell frames
  screenshot                    Capture current visible viewport image to state/frames/
  zoom <sampleId> <cell> [vid]  Get original frame path of cell (1-16) from saved storyboard (cross-process)
  listen [seconds]              Capture audio (2-20s, default 6s) & transcribe via offline cached Whisper
  comments [limit] [--scroll n] Open & read visible comments on the current video (optionally scroll n times)
  comment <text>                Post a single user-directed comment on the current video
  media-status                  Show upstream audio transcription configuration
  media-enable [backend]        Enable upstream media adapter setting
  media-disable                 Disable upstream media adapter setting
  note-save <text>              Save a markdown research note into state/notes.md
  note-list [query]             List or search saved notes in state/notes.md
  clean-cache                   Remove old captured frames, storyboards, and temp audio files
  help                          Show this help message
`);
}

function findEdgeExecutable() {
  const candidates = [
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

function findBinaryOnPath(name) {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || null;
  } catch {
    return null;
  }
}

function resolveWhisperPython() {
  if (process.env.DOUYIN_MEDIA_PYTHON && existsSync(process.env.DOUYIN_MEDIA_PYTHON)) {
    return process.env.DOUYIN_MEDIA_PYTHON;
  }
  if (existsSync('C:\\python\\python.exe')) {
    return 'C:\\python\\python.exe';
  }
  return findBinaryOnPath('python') || 'python';
}

function probeOfflineWhisper() {
  const pythonExe = resolveWhisperPython();
  if (!existsSync(WHISPER_HELPER)) {
    return { available: false, error: `Missing helper: ${WHISPER_HELPER}` };
  }
  try {
    const out = execFileSync(pythonExe, [WHISPER_HELPER, '--probe'], {
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(out);
  } catch (err) {
    return { available: false, python: pythonExe, error: err?.message || String(err) };
  }
}

function createAntigravityLimits() {
  return {
    stateDir: STATE_DIR,
    beforeAction() {
      return { allowed: true };
    },
    notePlayback() {},
    settleWatching() {},
    state() {
      return { enabled: true, allowed: true, mode: 'antigravity-user-directed', stateDir: STATE_DIR };
    },
    watch() {
      return () => {};
    },
  };
}

function createNoopPersonaMemory() {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') return undefined;
        return () => ({ personaEvidenceId: null, evidenceId: null });
      },
    }
  );
}

function createController(BrowserController) {
  // Omit controlDirectory so it matches core.mjs's module-level CONTROL, keeping pause/lock coherent.
  const controller = new BrowserController({
    source: 'api',
    videoLimits: createAntigravityLimits(),
    personaMemory: createNoopPersonaMemory(),
  });
  // Disable limitsEnabled so controller.close() disconnects CDP cleanly without pausing video playback!
  controller.limitsEnabled = false;
  return controller;
}

function extFromMime(mimeType) {
  if (typeof mimeType === 'string' && mimeType.includes('png')) return 'png';
  if (typeof mimeType === 'string' && mimeType.includes('webp')) return 'webp';
  return 'jpg';
}

function persistBase64ToFile(base64Data, targetPath) {
  const clean = base64Data.replace(/^data:[^;]+;base64,/, '');
  writeFileSync(targetPath, Buffer.from(clean, 'base64'));
  return targetPath;
}

function persistBase64Image(base64Data, mimeType, prefix) {
  const ext = extFromMime(mimeType);
  const filename = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  return persistBase64ToFile(base64Data, path.join(FRAMES_DIR, filename));
}

function pruneArtifacts() {
  try {
    const frameFiles = readdirSync(FRAMES_DIR)
      .map((name) => {
        const full = path.join(FRAMES_DIR, name);
        return { full, mtime: statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const item of frameFiles.slice(MAX_FRAMES_KEEP)) {
      rmSync(item.full, { recursive: true, force: true });
    }
  } catch {}

  try {
    const sbDirs = readdirSync(STORYBOARDS_DIR)
      .map((name) => {
        const full = path.join(STORYBOARDS_DIR, name);
        return { full, mtime: statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const item of sbDirs.slice(MAX_STORYBOARDS_KEEP)) {
      rmSync(item.full, { recursive: true, force: true });
    }
  } catch {}
}

function handleObserveMedia(result, prepareVideoFrames) {
  if (!result || typeof result !== 'object') return result;
  const out = { ...result };

  if (Array.isArray(out.frames) && out.frames.length > 0) {
    const rawFrames = out.frames.map((f) => ({ ...f }));
    const sampleId = randomUUID();
    const sbDir = path.join(STORYBOARDS_DIR, sampleId);
    mkdirSync(sbDir, { recursive: true });

    const savedCells = rawFrames.map((frame, index) => {
      const cellNum = index + 1;
      const copy = { ...frame, cell: cellNum };
      if (typeof copy.data === 'string' && copy.data.length > 0) {
        const ext = extFromMime(copy.mimeType);
        const cellPath = path.join(sbDir, `cell-${cellNum}.${ext}`);
        copy.path = persistBase64ToFile(copy.data, cellPath);
        delete copy.data;
      }
      return copy;
    });

    let storyboardPath = null;
    let storyboardSummary = null;
    let storyboardManifest = null;
    try {
      const packed = prepareVideoFrames(rawFrames);
      if (packed?.manifest?.status === 'storyboard' && typeof packed.frames?.[0]?.data === 'string') {
        storyboardPath = persistBase64ToFile(packed.frames[0].data, path.join(sbDir, 'storyboard.jpg'));
        storyboardSummary = packed.summary || null;
        storyboardManifest = packed.manifest;
      }
    } catch {
      // Fallback gracefully to saved individual cell frames.
    }

    const videoId = out.state?.video?.id || savedCells.find((c) => c.videoId)?.videoId || null;
    const diskManifest = {
      sampleId,
      videoId,
      createdAt: new Date().toISOString(),
      storyboardPath,
      storyboardSummary,
      storyboardMeta: storyboardManifest,
      cells: savedCells,
    };
    writeFileSync(path.join(sbDir, 'manifest.json'), JSON.stringify(diskManifest, null, 2), 'utf8');

    out.storyboardSampleId = sampleId;
    if (storyboardPath) out.storyboardPath = storyboardPath;
    if (storyboardSummary) out.storyboardSummary = storyboardSummary;
    out.frames = savedCells;
  }

  for (const key of ['frame', 'storyboard', 'image']) {
    const item = out[key];
    if (item && typeof item === 'object' && typeof item.data === 'string' && item.data.length > 0) {
      out[key] = {
        ...item,
        path: persistBase64Image(item.data, item.mimeType, key),
      };
      delete out[key].data;
    } else if (typeof item === 'string' && item.length > 200) {
      out[`${key}Path`] = persistBase64Image(item, out.mimeType || 'image/jpeg', key);
      delete out[key];
    }
  }

  pruneArtifacts();
  return out;
}

function handleZoom(args) {
  const [sampleId, cellStr, videoId] = args;
  if (!sampleId || !cellStr) {
    throw new Error('Usage: zoom <sampleId> <cell> [videoId]');
  }
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(sampleId)) {
    throw new Error(`Invalid sampleId: ${sampleId}`);
  }
  const cell = Number(cellStr);
  if (!Number.isInteger(cell) || cell < 1) {
    throw new Error(`Invalid cell index: ${cellStr}`);
  }
  const manifestPath = path.join(STORYBOARDS_DIR, sampleId, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Storyboard sample not found on disk: ${sampleId}. Run observe first.`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (videoId && manifest.videoId && String(manifest.videoId) !== String(videoId)) {
    throw new Error(`Video ID mismatch: sample belongs to ${manifest.videoId}, got ${videoId}`);
  }
  const entry = manifest.cells?.find((c) => c.cell === cell);
  if (!entry || !entry.path || !existsSync(entry.path)) {
    throw new Error(`Cell ${cell} not found in sample ${sampleId} (valid: 1..${manifest.cells?.length || 0})`);
  }
  return {
    ok: true,
    sampleId,
    cell,
    videoId: manifest.videoId,
    time: entry.time ?? null,
    path: entry.path,
    mimeType: entry.mimeType || 'image/jpeg',
    note: 'Original full-resolution frame for the requested storyboard cell.',
  };
}

function annotateAuthStatus(result) {
  if (!result || typeof result !== 'object') return result;
  const st = result.state || result;
  if (st && (st.loginRequired || st.verificationRequired)) {
    return {
      ...result,
      actionRequired: 'MANUAL_LOGIN_OR_CAPTCHA',
      message:
        'Douyin requires manual login or CAPTCHA verification in the dedicated Edge window. Ask the user to complete it directly before continuing.',
    };
  }
  return result;
}

async function loadUpstream() {
  const corePath = path.join(UPSTREAM_ROOT, 'core.mjs');
  const runtimePath = path.join(UPSTREAM_ROOT, 'playwright-runtime.mjs');
  const mediaPath = path.join(UPSTREAM_ROOT, 'media', 'index.mjs');
  const storyboardPath = path.join(UPSTREAM_ROOT, 'video-storyboard.mjs');
  const commentPath = path.join(UPSTREAM_ROOT, 'comment-browser.mjs');
  if (!existsSync(corePath)) {
    throw new Error(`Upstream engine not found at: ${UPSTREAM_ROOT}`);
  }
  const [{ BrowserController }, runtimeMod, mediaMod, storyboardMod, commentMod] = await Promise.all([
    import(pathToFileURL(corePath).href),
    import(pathToFileURL(runtimePath).href),
    import(pathToFileURL(mediaPath).href),
    import(pathToFileURL(storyboardPath).href),
    existsSync(commentPath) ? import(pathToFileURL(commentPath).href) : Promise.resolve({}),
  ]);
  return {
    BrowserController,
    chromium: runtimeMod.chromium,
    MediaAdapter: mediaMod.MediaAdapter,
    prepareVideoFrames: storyboardMod.prepareVideoFrames,
    CommentBrowser: commentMod.CommentBrowser || null,
  };
}

async function runDoctor(outFile) {
  const edgePath = findEdgeExecutable();
  const ffmpegPath = findBinaryOnPath('ffmpeg');
  const whisperProbe = probeOfflineWhisper();
  let engineLoaded = false;
  let storyboardEngineLoaded = false;
  let playwrightCore = false;
  let controllerReady = false;
  let limitsAutoPauseDisabled = false;
  let engineError = null;

  try {
    const { BrowserController, chromium, prepareVideoFrames } = await loadUpstream();
    engineLoaded = typeof BrowserController === 'function';
    storyboardEngineLoaded = typeof prepareVideoFrames === 'function';
    playwrightCore = typeof chromium?.connectOverCDP === 'function';
    const controller = createController(BrowserController);
    controllerReady = Boolean(controller);
    limitsAutoPauseDisabled = controller.limitsEnabled === false;
  } catch (err) {
    engineError = err?.message || String(err);
  }

  const ok = Boolean(edgePath && engineLoaded && storyboardEngineLoaded && playwrightCore && controllerReady && limitsAutoPauseDisabled);
  emitOutput(
    {
      ok,
      nodeVersion: process.version,
      upstreamRoot: UPSTREAM_ROOT,
      stateDir: STATE_DIR,
      edgeFound: Boolean(edgePath),
      edgePath,
      playwrightCore,
      engineLoaded,
      storyboardEngineLoaded,
      controllerReady,
      limitsAutoPauseDisabled,
      ffmpegFound: Boolean(ffmpegPath),
      ffmpegPath,
      whisperProbe,
      engineError,
    },
    outFile
  );
  if (!ok) process.exitCode = 1;
}

function handleNotes(action, args, outFile) {
  const text = args.join(' ').trim();
  if (action === 'note-save') {
    if (!text) throw new Error('Usage: note-save <text>');
    const stamp = new Date().toISOString();
    const entry = `\n## [${stamp}]\n\n${text}\n`;
    appendFileSync(NOTES_FILE, entry, 'utf8');
    emitOutput({ ok: true, notesFile: NOTES_FILE, savedLength: text.length }, outFile);
    return;
  }

  if (!existsSync(NOTES_FILE)) {
    emitOutput({ ok: true, notesFile: NOTES_FILE, count: 0, entries: [] }, outFile);
    return;
  }
  const raw = readFileSync(NOTES_FILE, 'utf8');
  const blocks = raw
    .split(/\n(?=## \[)/)
    .map((b) => b.trim())
    .filter(Boolean);
  const filtered = text ? blocks.filter((b) => b.toLowerCase().includes(text.toLowerCase())) : blocks;
  emitOutput(
    {
      ok: true,
      notesFile: NOTES_FILE,
      count: filtered.length,
      entries: filtered,
    },
    outFile
  );
}

function handleCleanCache(outFile) {
  let removedFrames = 0;
  let removedStoryboards = 0;
  let removedAudio = 0;
  for (const name of readdirSync(FRAMES_DIR)) {
    rmSync(path.join(FRAMES_DIR, name), { recursive: true, force: true });
    removedFrames++;
  }
  for (const name of readdirSync(STORYBOARDS_DIR)) {
    rmSync(path.join(STORYBOARDS_DIR, name), { recursive: true, force: true });
    removedStoryboards++;
  }
  for (const name of readdirSync(AUDIO_DIR)) {
    rmSync(path.join(AUDIO_DIR, name), { recursive: true, force: true });
    removedAudio++;
  }
  emitOutput({ ok: true, removedFrames, removedStoryboards, removedAudio }, outFile);
}

async function handleListen(args, whisperModel, BrowserController, outFile) {
  const parsed = args[0] !== undefined ? Number(args[0]) : 6;
  const seconds = Number.isFinite(parsed) ? Math.max(2, Math.min(20, Math.round(parsed))) : 6;
  const controller = createController(BrowserController);
  let captured;
  try {
    captured = await controller.captureAudio(seconds);
  } finally {
    await controller.close();
  }

  if (!captured || typeof captured.data !== 'string' || !captured.data.length) {
    throw new Error('Failed to capture audio from active Douyin video.');
  }

  const audioFile = path.join(AUDIO_DIR, `capture-${randomUUID()}.webm`);
  writeFileSync(audioFile, Buffer.from(captured.data, 'base64'));
  try {
    const pythonExe = resolveWhisperPython();
    const ffmpegExe = findBinaryOnPath('ffmpeg');
    const pyArgs = [WHISPER_HELPER, '--audio', audioFile, '--language', 'zh'];
    if (whisperModel) {
      pyArgs.push('--model', whisperModel);
    }
    if (ffmpegExe) {
      pyArgs.push('--ffmpeg-dir', path.dirname(ffmpegExe));
    }
    const rawOut = execFileSync(pythonExe, pyArgs, {
      encoding: 'utf8',
      timeout: 180_000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const transcription = JSON.parse(rawOut);
    emitOutput(
      {
        ok: true,
        videoId: captured.videoId,
        beforeTime: captured.beforeTime,
        afterTime: captured.afterTime,
        seconds,
        state: captured.state,
        transcription,
      },
      outFile
    );
  } finally {
    rmSync(audioFile, { force: true });
  }
}

async function ensureCommentPanelOpen(page) {
  const alreadyOpen = await page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
    };
    const items = [...document.querySelectorAll('[data-e2e="comment-item"],[data-e2e="comment-list"],.comment-input-inner-container')].filter(
      (el) => visible(el) && !el.closest('[data-e2e="im-dialog"],[data-e2e="conversation-item"]')
    );
    return items.length > 0;
  });
  if (alreadyOpen) return true;

  const triggerSelectors = [
    '[data-e2e="feed-comment-icon"]',
    '[data-e2e="comment-icon"]',
    '[data-e2e="video-player-comment"]',
  ];
  for (const sel of triggerSelectors) {
    const loc = page.locator(sel).filter({ visible: true }).first();
    if (await loc.count()) {
      await loc.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(900);
      const opened = await page.evaluate(() =>
        [...document.querySelectorAll('[data-e2e="comment-item"],[data-e2e="comment-list"],.comment-input-inner-container')].some((el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
        })
      );
      if (opened) return true;
    }
  }
  return false;
}

async function handleReadComments(args, scrollSteps, BrowserController, outFile) {
  const parsedLimit = args[0] !== undefined ? Number(args[0]) : 20;
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(80, Math.round(parsedLimit))) : 20;
  const scrolls = Number.isFinite(scrollSteps) ? Math.max(0, Math.min(10, Math.round(scrollSteps))) : 0;

  const controller = createController(BrowserController);
  try {
    const status = annotateAuthStatus(await controller.execute('douyin_status', {}));
    if (status?.actionRequired === 'MANUAL_LOGIN_OR_CAPTCHA') {
      emitOutput(status, outFile);
      return;
    }

    const result = await controller.withPage(async (page) => {
      const panelOpen = await ensureCommentPanelOpen(page);
      if (panelOpen && scrolls > 0) {
        for (let step = 0; step < scrolls; step++) {
          await page.evaluate(() => {
            const list =
              document.querySelector('[data-e2e="comment-list"]') ||
              document.querySelector('[data-e2e="comment-item"]')?.parentElement;
            if (!list) return;
            let scroller = list;
            for (let el = list; el && el !== document.body; el = el.parentElement) {
              const s = getComputedStyle(el);
              if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 20) {
                scroller = el;
                break;
              }
            }
            scroller.scrollBy({ top: Math.max(480, Math.round(scroller.clientHeight * 0.85)), behavior: 'instant' });
          });
          await page.waitForTimeout(650);
        }
      }

      const extracted = await page.evaluate((maxItems) => {
        const privateArea = '[data-e2e="im-dialog"],[data-e2e="conversation-item"]';
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
        };
        const clean = (value) => String(value || '').replace(/[\u200B-\u200F\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
        const readTextWithEmoji = (root) => {
          if (!root) return '';
          let out = '';
          const walk = (node) => {
            if (node.nodeType === 3) {
              out += node.nodeValue || '';
              return;
            }
            if (node.nodeType !== 1) return;
            const s = getComputedStyle(node);
            if (s.display === 'none' || s.visibility === 'hidden') return;
            if (node.tagName === 'BR') {
              out += '\n';
              return;
            }
            if (node.tagName === 'IMG') {
              const alt = node.getAttribute('alt');
              if (alt) out += alt;
              return;
            }
            for (const child of node.childNodes) walk(child);
          };
          walk(root);
          return clean(out);
        };

        const rows = [...document.querySelectorAll('[data-e2e="comment-item"]')].filter(
          (row) => visible(row) && !row.closest(privateArea) && !row.parentElement?.closest('[data-e2e="comment-item"]')
        );
        const comments = [];
        for (const row of rows.slice(0, maxItems)) {
          const owned = (sel) => [...row.querySelectorAll(sel)].filter((el) => el.closest('[data-e2e="comment-item"]') === row);
          const commentId =
            row.getAttribute('data-comment-id') ||
            /^comment_(\d+)$/.exec(row.id || '')?.[1] ||
            owned('[id^="tooltip_"]').map((el) => /^tooltip_(\d+)$/.exec(el.id || '')?.[1]).find(Boolean) ||
            null;
          const contentNode = owned('[data-e2e="comment-content"],.comment-item-content,.FduGc_lz > .Sh1Da424')[0] || null;
          const text = readTextWithEmoji(contentNode) || clean(row.innerText).slice(0, 240);
          const authorNode = owned('[data-e2e="comment-user-name"],a[href*="/user/"]').find((el) => clean(el.textContent));
          const author = authorNode ? clean(authorNode.textContent) : null;
          const rawText = clean(row.innerText);
          const timeMatch = rawText.match(/(?:刚刚|\d+\s*(?:秒|分钟|小时|天|周|月|年)前|\d{4}-\d{2}-\d{2}|\d{2}-\d{2})(?:\s*·\s*[^\s]+)?/);
          const replyMatch = rawText.match(/展开\d+条回复/);
          const likeNode = owned('[data-e2e="comment-like-count"],.comment-item-stats-container span').find((el) => /^\d+(?:\.\d+)?[万wW]?$/.test(clean(el.textContent)));
          comments.push({
            index: comments.length + 1,
            commentId,
            author,
            text,
            likes: likeNode ? clean(likeNode.textContent) : null,
            time: timeMatch ? timeMatch[0] : null,
            repliesHint: replyMatch ? replyMatch[0] : null,
          });
        }
        return {
          totalVisible: rows.length,
          comments,
        };
      }, limit);

      return {
        ok: true,
        videoId: status?.state?.video?.id || status?.video?.id || null,
        title: status?.state?.video?.description || status?.video?.description || null,
        url: page.url(),
        commentPanelOpen: panelOpen,
        scrolledSteps: scrolls,
        totalVisible: extracted.totalVisible,
        returned: extracted.comments.length,
        comments: extracted.comments,
      };
    });

    emitOutput(result, outFile);
  } finally {
    await controller.close();
  }
}

async function handlePostComment(args, BrowserController, CommentBrowser, outFile) {
  const text = args.join(' ').trim();
  if (!text) {
    throw new Error('Usage: comment <text>');
  }
  if (!CommentBrowser) {
    throw new Error('Upstream comment-browser.mjs not found in UPSTREAM_ROOT.');
  }

  const controller = createController(BrowserController);
  let commentBrowser = null;
  try {
    const status = annotateAuthStatus(await controller.execute('douyin_status', {}));
    if (status?.actionRequired === 'MANUAL_LOGIN_OR_CAPTCHA') {
      emitOutput(status, outFile);
      return;
    }

    const st = status?.state || status;
    const expectedVideoId = st?.video?.id ? String(st.video.id) : null;
    if (!expectedVideoId || !/^\d{1,64}$/.test(expectedVideoId)) {
      throw new Error('No active Douyin video detected. Open a video first (e.g. `open`, `search`, or `video <url>`).');
    }

    await controller.withPage(async (page) => {
      await ensureCommentPanelOpen(page);
    });
    await controller.close();

    const commentController = createController(BrowserController);
    commentBrowser = new CommentBrowser({
      source: 'api',
      controller: commentController,
      videoLimits: createAntigravityLimits(),
      stateDir: STATE_DIR,
    });

    const authorize = async () => true;
    authorize.beginDispatch = async () => () => {};

    const postResult = await commentBrowser.post({ expectedVideoId, text }, { authorize });
    emitOutput({ ok: Boolean(postResult?.confirmed), videoId: expectedVideoId, text, result: postResult }, outFile);
  } finally {
    await controller.close().catch(() => {});
    if (commentBrowser?.controller) {
      await commentBrowser.controller.close().catch(() => {});
    }
  }
}

async function handleWatchFeed(args, BrowserController, prepareVideoFrames, outFile) {
  const parsedCount = args[0] !== undefined ? Number(args[0]) : 3;
  const count = Number.isFinite(parsedCount) ? Math.max(1, Math.min(10, Math.round(parsedCount))) : 3;
  const parsedSec = args[1] !== undefined ? Number(args[1]) : 3;
  const seconds = Number.isFinite(parsedSec) ? Math.max(1, Math.min(8, Math.round(parsedSec))) : 3;

  const controller = createController(BrowserController);
  const items = [];
  let interrupted = null;
  try {
    for (let i = 0; i < count; i++) {
      if (i > 0) {
        const nextRes = annotateAuthStatus(await controller.execute('douyin_next', {}));
        if (nextRes?.actionRequired === 'MANUAL_LOGIN_OR_CAPTCHA') {
          interrupted = nextRes;
          break;
        }
      }
      let observed = await controller.execute('douyin_observe', { seconds });
      observed = handleObserveMedia(observed, prepareVideoFrames);
      observed = annotateAuthStatus(observed);
      if (observed?.actionRequired === 'MANUAL_LOGIN_OR_CAPTCHA') {
        interrupted = observed;
        break;
      }
      const st = observed?.state || {};
      items.push({
        index: i + 1,
        videoId: st.video?.id || null,
        author: st.video?.author || null,
        description: st.video?.description || null,
        url: st.video?.url || st.url || null,
        storyboardSampleId: observed.storyboardSampleId || null,
        storyboardPath: observed.storyboardPath || null,
        storyboardSummary: observed.storyboardSummary || null,
      });
    }
    emitOutput(
      {
        ok: !interrupted,
        watchedCount: items.length,
        requestedCount: count,
        secondsPerVideo: seconds,
        ...(interrupted ? { actionRequired: interrupted.actionRequired, message: interrupted.message } : {}),
        items,
      },
      outFile
    );
  } finally {
    await controller.close();
  }
}

async function main() {
  const { outFile, whisperModel, scrollSteps, positional } = parseCliArgs(process.argv.slice(2));
  const [action = 'help', ...rest] = positional;

  if (action === 'help' || action === '--help' || action === '-h') {
    printHelp();
    return;
  }
  if (action === 'doctor') {
    await runDoctor(outFile);
    return;
  }
  if (action === 'note-save' || action === 'note-list') {
    handleNotes(action, rest, outFile);
    return;
  }
  if (action === 'clean-cache') {
    handleCleanCache(outFile);
    return;
  }
  if (action === 'zoom') {
    emitOutput(handleZoom(rest), outFile);
    return;
  }

  const { BrowserController, MediaAdapter, prepareVideoFrames, CommentBrowser } = await loadUpstream();

  if (['media-status', 'media-enable', 'media-disable'].includes(action)) {
    const media = new MediaAdapter();
    const result =
      action === 'media-status'
        ? await media.status()
        : await media.saveSettings(
            { enabled: action === 'media-enable', ...(rest[0] ? { backend: rest[0] } : {}) },
            { explicit: true }
          );
    emitOutput(result, outFile);
    return;
  }

  if (action === 'listen') {
    await handleListen(rest, whisperModel, BrowserController, outFile);
    return;
  }
  if (action === 'comments' || action === 'read-comments') {
    await handleReadComments(rest, scrollSteps, BrowserController, outFile);
    return;
  }
  if (action === 'comment' || action === 'post-comment') {
    await handlePostComment(rest, BrowserController, CommentBrowser, outFile);
    return;
  }
  if (action === 'watch') {
    await handleWatchFeed(rest, BrowserController, prepareVideoFrames, outFile);
    return;
  }

  const simpleMap = {
    open: 'douyin_open',
    login: 'douyin_open',
    status: 'douyin_status',
    next: 'douyin_next',
    previous: 'douyin_previous',
    play: 'douyin_play',
    pause: 'douyin_pause',
    screenshot: 'douyin_screenshot',
  };

  let toolName = simpleMap[action];
  let toolArgs = {};

  if (!toolName) {
    if (action === 'search') {
      const query = rest.join(' ').trim();
      if (!query) throw new Error('Usage: search <query>');
      toolName = 'douyin_search';
      toolArgs = { query };
    } else if (action === 'video') {
      const target = (rest[0] || '').trim();
      if (!target) throw new Error('Usage: video <index-or-url>');
      toolName = 'douyin_open_video';
      toolArgs = /^\d+$/.test(target) ? { index: Number(target) } : { url: target };
    } else if (action === 'observe') {
      const parsed = rest[0] !== undefined ? Number(rest[0]) : 3;
      const seconds = Number.isFinite(parsed) ? Math.max(1, Math.min(10, parsed)) : 3;
      toolName = 'douyin_observe';
      toolArgs = { seconds };
    } else {
      throw new Error(`Unknown or disallowed command: ${action}. Run with --help to see supported commands.`);
    }
  }

  const controller = createController(BrowserController);
  try {
    let result = await controller.execute(toolName, toolArgs);
    result = handleObserveMedia(result, prepareVideoFrames);
    result = annotateAuthStatus(result);
    emitOutput(result, outFile);
  } finally {
    await controller.close();
  }
}

main().catch((err) => {
  process.stderr.write(Buffer.from(JSON.stringify({ ok: false, error: err?.message || String(err) }, null, 2) + '\n', 'utf8'));
  process.exitCode = 1;
});
