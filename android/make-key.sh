#!/usr/bin/env bash
# Makes the key that signs the Android app. Run once, on your own computer.
# Phones only accept updates signed with the same key, so keep the file safe.
set -euo pipefail
file="${1:-$HOME/maxnet-android-key.p12}"
if [ -e "$file" ]; then echo "$file already exists. Phones that have the app need that same key, so it was left alone."; exit 1; fi
command -v openssl >/dev/null || { echo "This needs openssl."; exit 1; }
umask 077
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export KEY_PASSWORD
KEY_PASSWORD="$(openssl rand -hex 24)"
openssl req -x509 -newkey rsa:4096 -nodes -days 12000 -subj "/CN=MaxNet" -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
openssl pkcs12 -export -name maxnet -inkey "$work/key.pem" -in "$work/cert.pem" -out "$work/key.p12" -passout env:KEY_PASSWORD
mv "$work/key.p12" "$file"
printf '%s\n' "$KEY_PASSWORD" > "$file.password"
base64 < "$file" | tr -d '\n' > "$file.base64"
cat <<TEXT
Made the signing key:
  $file            keep a copy somewhere safe, such as a USB stick
  $file.password   its password; keep it with the key

Now add two secrets on GitHub: the repository's Settings, then
Secrets and variables, Actions, New repository secret:
  ANDROID_KEY            everything in $file.base64
  ANDROID_KEY_PASSWORD   everything in $file.password

Never put these files in the repository or send them to anyone.
TEXT
