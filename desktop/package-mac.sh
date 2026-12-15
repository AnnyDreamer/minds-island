#!/bin/bash
# 本机调试包，仅使用本地签名。
set -euo pipefail
app='dist-desktop/心灵岛屿.app'
resources="$app/Contents/Resources"
plist="$app/Contents/Info.plist"
ditto node_modules/electron/dist/Electron.app "$app"
mkdir -p "$resources/app/desktop" "$resources/app/dist-desktop"
cp desktop/main.cjs desktop/preload.cjs "$resources/app/desktop/"
cp -R dist-desktop/{index.html,assets,desktop} "$resources/app/dist-desktop/"
printf '%s\n' '{"name":"mind-islands","productName":"心灵岛屿","main":"desktop/main.cjs","version":"1.0.0"}' > "$resources/app/package.json"
plutil -replace CFBundleIdentifier -string local.mindislands.desktop "$plist"
plutil -replace CFBundleName -string 心灵岛屿 "$plist"
plutil -replace CFBundleDisplayName -string 心灵岛屿 "$plist"
codesign --force --deep --sign - "$app"
codesign --verify --deep "$app"
