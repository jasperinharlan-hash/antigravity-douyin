#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..');
const UPSTREAM_REPO = 'https://github.com/LockyBee/dsh-douyin-agent.git';
const DEFAULT_VENDOR_DIR = path.join(SKILL_ROOT, 'vendor', 'dsh-douyin-agent');

function run(cmd, args, cwd = SKILL_ROOT, extraEnv = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

function findExistingUpstream() {
  const candidates = [
    process.env.DOUYIN_UPSTREAM_ROOT,
    DEFAULT_VENDOR_DIR,
    path.join(os.homedir(), 'Developer', 'dsh-douyin-agent'),
    path.resolve(SKILL_ROOT, '..', 'dsh-douyin-agent'),
  ].filter(Boolean);
  return candidates.find((dir) => existsSync(path.join(dir, 'core.mjs'))) || null;
}

function linkSkill(targetDir) {
  const parent = path.dirname(targetDir);
  mkdirSync(parent, { recursive: true });
  if (path.resolve(targetDir) === path.resolve(SKILL_ROOT)) return;
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }
  if (process.platform === 'win32') {
    execFileSync('cmd', ['/c', 'mklink', '/J', targetDir, SKILL_ROOT], { stdio: 'inherit' });
  } else {
    execFileSync('ln', ['-s', SKILL_ROOT, targetDir], { stdio: 'inherit' });
  }
}

function main() {
  const args = new Set(process.argv.slice(2));
  let upstreamDir = findExistingUpstream();

  if (!upstreamDir) {
    mkdirSync(path.dirname(DEFAULT_VENDOR_DIR), { recursive: true });
    console.log(`Cloning upstream engine into ${DEFAULT_VENDOR_DIR}...`);
    run('git', ['clone', '--depth', '1', UPSTREAM_REPO, DEFAULT_VENDOR_DIR], SKILL_ROOT);
    upstreamDir = DEFAULT_VENDOR_DIR;
  } else {
    console.log(`Using existing upstream engine at: ${upstreamDir}`);
  }

  const hasPlaywrightCore =
    existsSync(path.join(upstreamDir, 'node_modules', 'playwright-core')) ||
    existsSync(path.join(upstreamDir, 'node_modules', '@playwright', 'mcp'));

  if (!hasPlaywrightCore) {
    console.log('Installing playwright-core without downloading bundled browsers...');
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    run(npmCmd, ['install', '--no-save', 'playwright-core'], upstreamDir, {
      PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
    });
  } else {
    console.log('playwright-core runtime already present.');
  }

  if (args.has('--link-agents')) {
    const home = os.homedir();
    const targets = [
      path.join(home, '.gemini', 'config', 'skills', 'antigravity-douyin'),
      path.join(home, '.codex', 'skills', 'antigravity-douyin'),
      path.join(home, '.agents', 'skills', 'antigravity-douyin'),
    ];
    for (const target of targets) {
      linkSkill(target);
    }
  }

  console.log('\nRunning doctor verification...');
  run('node', [path.join(__dirname, 'douyin_ag.mjs'), 'doctor'], SKILL_ROOT, {
    DOUYIN_UPSTREAM_ROOT: upstreamDir,
  });
}

main();
