#!/usr/bin/env bash
# ============================================================
# Portfolio98 — Pull latest code from git and rebuild/restart.
# Safe to run while the site is live; it stops first, rebuilds,
# then restarts automatically.
# ============================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$REPO_DIR/selfhost/logs"
mkdir -p "$LOG_DIR"

# Timestamp helper
ts() { date '+%Y-%m-%d %H:%M:%S'; }

log() { echo "[$(ts)] $*" | tee -a "$LOG_DIR/update.log"; }

GAME_ASSETS_READY=0
prepare_game_assets() {
  log "Preparing self-hosted game assets (about 5.5 GB if missing)..."
  if ! python3 "$REPO_DIR/selfhost/install-game-assets.py" 2>&1 | tee -a "$LOG_DIR/update.log"; then
    log "ERROR: Game asset installation failed."
    return 1
  fi
  GAME_ASSETS_READY=1
}

log "============================================================"
log "  Portfolio98 Update"
log "  Repo: $REPO_DIR"
log "============================================================"

cd "$REPO_DIR"

# Source nvm if needed
export NVM_DIR="$HOME/.nvm"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"

# ── 1. Check we're inside a git repo ────────────────────────
if ! git -C "$REPO_DIR" rev-parse --is-inside-work-tree &>/dev/null; then
  log "ERROR: $REPO_DIR is not a git repository."
  log "If you downloaded a zip instead of cloning, updates must be done manually."
  exit 1
fi

# ── 2. Show current state ────────────────────────────────────
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
BEFORE_SHA=$(git rev-parse --short HEAD)
log "Current branch : $CURRENT_BRANCH"
log "Current commit : $BEFORE_SHA"

# Refuse dirty working trees instead of asking to continue into a Git pull that
# may overwrite local files. Include untracked files so new uncommitted work is
# visible before checkout or any service/build steps.
LOCAL_CHANGES="$(git status --porcelain --untracked-files=all)"
if [[ -n "$LOCAL_CHANGES" ]]; then
  log "ERROR: Local changes prevent a safe update."
  log "No pull, service stop, dependency install, build, or restart was attempted."
  log "Review these files with 'git status --short' and inspect changes before retrying:"
  printf '%s\n' "$LOCAL_CHANGES" | tee -a "$LOG_DIR/update.log"
  log "Commit or selectively stash changes first. If pnpm-lock.yaml is the only change,"
  log "preserve it before retrying with:"
  log "  git stash push -m 'before Portfolio98 update' -- pnpm-lock.yaml"
  log "The stash is kept separate; do not apply it over the incoming lockfile without review."
  exit 1
fi

# ── 3. Pull ──────────────────────────────────────────────────
log "Pulling from origin/$CURRENT_BRANCH ..."
git pull --ff-only origin "$CURRENT_BRANCH" 2>&1 | tee -a "$LOG_DIR/update.log"

AFTER_SHA=$(git rev-parse --short HEAD)
if [ "$BEFORE_SHA" = "$AFTER_SHA" ]; then
  log "Already up to date (commit $AFTER_SHA). Checking game assets."
  if ! prepare_game_assets; then
    log "The running site was left untouched."
    exit 1
  fi
  log "Game asset check complete; the running site was not stopped."
  read -rp "Force rebuild anyway? (y/N) " rebuild_anyway || rebuild_anyway=""
  [[ "$rebuild_anyway" =~ ^[Yy]$ ]] || { log "Done."; exit 0; }
fi

log "Updated: $BEFORE_SHA → $AFTER_SHA"
git log --oneline "$BEFORE_SHA..$AFTER_SHA" | tee -a "$LOG_DIR/update.log" || true

# ── Dependency preflight: do not stop services for an incompatible installer ──
PNPM_PACKAGE="$(node -p 'require(process.argv[1]).packageManager' "$REPO_DIR/package.json")"
if [[ ! "$PNPM_PACKAGE" =~ ^pnpm@[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  log "ERROR: package.json must specify an exact pnpm packageManager version."
  log "Services have not been stopped."
  exit 1
fi
PNPM_VERSION="${PNPM_PACKAGE#pnpm@}"
CURRENT_PNPM_VERSION="$(pnpm --version 2>>"$LOG_DIR/update.log" || true)"
if [[ "$CURRENT_PNPM_VERSION" != "$PNPM_VERSION" ]]; then
  log "ERROR: This update requires $PNPM_PACKAGE (current: ${CURRENT_PNPM_VERSION:-not available})."
  log "Run: npm install -g $PNPM_PACKAGE"
  log "Then retry this updater; choose yes if it asks to force a rebuild."
  log "Services have not been stopped."
  exit 1
fi

log "Checking the frozen lockfile with pnpm $PNPM_VERSION before stopping services..."
# Frozen + lockfile-only validates config/manifests without replacing installed
# dependencies, running lifecycle scripts, fetching packages, or rewriting the lock.
if ! pnpm install --frozen-lockfile --lockfile-only --ignore-scripts --offline 2>&1 | tee -a "$LOG_DIR/update.log"; then
  log "ERROR: Dependency preflight failed. Services have not been stopped."
  log "Do not bypass an overrides mismatch by regenerating the lockfile; check the required pnpm version."
  exit 1
fi

# ── Game asset preflight: download before stopping the current site ──────────
if [[ "$GAME_ASSETS_READY" != "1" ]]; then
  if ! prepare_game_assets; then
    log "Services have not been stopped."
    exit 1
  fi
fi

# ── 4. Stop services ─────────────────────────────────────────
log "Stopping services..."
bash "$REPO_DIR/selfhost/stop.sh" 2>&1 | tee -a "$LOG_DIR/update.log"

# ── 5. Install dependencies ──────────────────────────────────
log "Installing / updating dependencies..."
pnpm install --frozen-lockfile 2>&1 | tee -a "$LOG_DIR/update.log"

# ── 6. Build ─────────────────────────────────────────────────
log "Building API server..."
pnpm --filter @workspace/api-server run build 2>&1 | tee -a "$LOG_DIR/update.log"

log "Building frontend..."
PORT=5000 BASE_PATH="/" pnpm --filter @workspace/photo-desktop run build 2>&1 | tee -a "$LOG_DIR/update.log"
log "Building desktop companion..."
PORT=5000 BASE_PATH="/companion/" pnpm --filter @workspace/maxnet-desktop run build 2>&1 | tee -a "$LOG_DIR/update.log"

# ── 7. Restart ───────────────────────────────────────────────
log "Starting services..."
bash "$REPO_DIR/selfhost/start.sh" 2>&1 | tee -a "$LOG_DIR/update.log"

log "============================================================"
log "  Update complete! Running commit: $AFTER_SHA"
log "  Log saved to: $LOG_DIR/update.log"
log "============================================================"
