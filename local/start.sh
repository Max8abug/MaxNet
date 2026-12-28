#!/usr/bin/env bash
# Starts MaxNet on a Linux or Mac laptop: bash local/start.sh
# Uses Node.js 24 if it is installed, otherwise downloads a private copy.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
VERSION=v24.24.0
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]; then
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) NAME=linux-x64; SUM=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
    Linux-aarch64) NAME=linux-arm64; SUM=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
    Darwin-arm64) NAME=darwin-arm64; SUM=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    Darwin-x86_64) NAME=darwin-x64; SUM=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    *) echo "MaxNet can't run on this kind of computer ($(uname -s) $(uname -m))." >&2; exit 1 ;;
  esac
  NODE="$PWD/tools/node-$VERSION-$NAME"
  if [ ! -x "$NODE/bin/node" ]; then
    echo "  Downloading Node.js (once)..."
    mkdir -p tools
    curl -fsSL "https://nodejs.org/dist/$VERSION/node-$VERSION-$NAME.tar.gz" -o tools/node.tar.gz ||
      { echo "  That needs the internet. Connect and start again." >&2; exit 1; }
    if command -v sha256sum >/dev/null; then GOT="$(sha256sum tools/node.tar.gz)"; else GOT="$(shasum -a 256 tools/node.tar.gz)"; fi
    if [ "${GOT%% *}" != "$SUM" ]; then rm -f tools/node.tar.gz; echo "  The download was damaged. Start again." >&2; exit 1; fi
    # Unpacked under another name first, so a half-finished copy is never used.
    mkdir -p tools/unpacking
    tar -xzf tools/node.tar.gz -C tools/unpacking
    rm -f tools/node.tar.gz
    mv "tools/unpacking/node-$VERSION-$NAME" "$NODE"
  fi
  export PATH="$NODE/bin:$PATH"
fi
exec node maxnet.mjs "$@"
