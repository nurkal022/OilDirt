#!/usr/bin/env bash
# Сборка офлайн-APK VR-лаборатории для Meta Quest (без Gradle — только утилиты Android SDK).
#   ./android/build.sh            — собрать  android/out/oildirt-vr-lab.apk
#   ./android/build.sh install    — собрать и установить на все подключённые очки (adb)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
BT="$SDK/build-tools/$(ls "$SDK/build-tools" | sort -V | tail -1)"
PLATFORM="$SDK/platforms/android-34/android.jar"
ADB="$SDK/platform-tools/adb"
if [ -z "${JAVA_HOME:-}" ] && [ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]; then
  export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi
JAVA_BIN="${JAVA_HOME:+$JAVA_HOME/bin/}"
OUT="$HERE/out"
APK="$OUT/oildirt-vr-lab.apk"
KS="$HERE/oildirt.keystore"   # постоянный ключ: обновления ставятся поверх старой версии

echo "▸ веб-сборка (vite)"
(cd "$ROOT" && npm run build --silent)

rm -rf "$OUT/build" && mkdir -p "$OUT/build/classes" "$OUT/build/assets/www"
cp -R "$ROOT/dist/." "$OUT/build/assets/www/"

echo "▸ ресурсы (aapt2)"
"$BT/aapt2" compile --dir "$HERE/res" -o "$OUT/build/res.zip"
"$BT/aapt2" link -o "$OUT/build/base.apk" -I "$PLATFORM" \
  --manifest "$HERE/AndroidManifest.xml" -A "$OUT/build/assets" \
  --java "$OUT/build/gen" "$OUT/build/res.zip" \
  -0 woff2 -0 woff -0 jpg -0 png

echo "▸ java → dex"
"${JAVA_BIN}javac" -source 11 -target 11 -nowarn -Xlint:-options -encoding UTF-8 \
  -classpath "$PLATFORM" -d "$OUT/build/classes" \
  $(find "$HERE/src" "$OUT/build/gen" -name '*.java')
"$BT/d8" --min-api 29 --lib "$PLATFORM" --output "$OUT/build" $(find "$OUT/build/classes" -name '*.class')
(cd "$OUT/build" && zip -q base.apk classes.dex)

echo "▸ выравнивание и подпись"
if [ ! -f "$KS" ]; then
  "${JAVA_BIN}keytool" -genkeypair -keystore "$KS" -storepass oildirt -keypass oildirt -alias oildirt \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=OilDirt VR Lab" >/dev/null 2>&1
fi
"$BT/zipalign" -f -p 4 "$OUT/build/base.apk" "$OUT/build/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:oildirt --key-pass pass:oildirt --out "$APK" "$OUT/build/aligned.apk"
echo "✓ $APK ($(du -h "$APK" | cut -f1))"

if [ "${1:-}" = "install" ]; then
  DEVICES=$("$ADB" devices | awk 'NR>1 && $2=="device" {print $1}')
  [ -z "$DEVICES" ] && { echo "✗ очки не найдены (adb devices). Подключите USB и разрешите отладку."; exit 1; }
  for d in $DEVICES; do
    echo "▸ установка на $d"
    "$ADB" -s "$d" install -r "$APK"
    "$ADB" -s "$d" shell am start -n kz.kaznu.oildirt/.MainActivity >/dev/null
  done
  echo "✓ установлено. В очках: Библиотека → Неизвестные источники → «Нефтешлам VR-лаборатория»"
fi
