#!/usr/bin/env bash
# Runs bin/tm2020 against stand-ins for curl and Wine, so it needs no runtime and no network.
set -euo pipefail

PROJECT="$(cd "$(dirname "$0")/.." && pwd)"
readonly PROJECT
readonly TM2020="${PROJECT}/bin/tm2020"
WORK="$(mktemp -d)"
readonly WORK
trap 'rm -rf "$WORK"' EXIT

export TM2020_ROOT="${WORK}/root"
export TM2020_CACHE="${WORK}/cache"
export TM2020_RUNTIME="${WORK}/runtime"
# start can update the app, so it must never be the real one, and nothing may reach macOS's databases.
export TM2020_APP="${WORK}/Trackmania 2020.app" TM2020_SUPPORT="${WORK}/support" LSREGISTER=/usr/bin/true
readonly PREFIX="${TM2020_ROOT}/prefix"

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

expect_exit() {
  local wanted="$1" code=0
  shift
  "$@" >"${WORK}/output" 2>&1 || code=$?
  test "$code" = "$wanted" || fail "$* exited with ${code}, wanted ${wanted}: $(cat "${WORK}/output")"
}

expect_output() {
  grep -qF -- "$1" "${WORK}/output" || fail "wanted '$1' in: $(cat "${WORK}/output")"
}

expect_exit 2 "$TM2020"
expect_output 'usage:'

for command in install connect stop; do
  expect_exit 1 "$TM2020" "$command"
  expect_output 'make build'
done

mkdir "${WORK}/bin"
cat >"${WORK}/bin/curl" <<'SH'
#!/bin/sh
printf '%s' "$CURL_RESPONSE"
SH
chmod +x "${WORK}/bin/curl"

check_download() {
  local wanted="$1" response="$2" result="$3"
  CURL_RESPONSE="$response" PATH="${WORK}/bin:${PATH}" expect_exit "$wanted" "$TM2020" check-download
  expect_output "$result"
}

check_download 1 '' 'NO ANSWER'
check_download 1 $'HTTP/1.1 403 Forbidden\r\n\r\n<title>Application Control Violation</title>' 'BLOCKED'
check_download 0 $'HTTP/1.1 403 Forbidden\r\nServer: AkamaiGHost\r\n\r\n' 'OPEN'
check_download 1 $'HTTP/1.1 403 Forbidden\r\nServer: filter\r\n\r\n<title>Page</title>' 'UNKNOWN'

mkdir -p "${TM2020_RUNTIME}/bin" "${TM2020_RUNTIME}/lib/dxvk/x32" "${TM2020_RUNTIME}/lib/dxvk/x64" "${TM2020_RUNTIME}/libexec"
touch "${TM2020_RUNTIME}/libexec/connect-idle.exe"
cat >"${TM2020_RUNTIME}/bin/wine" <<SH
#!/bin/sh
printf '%s\n' "\$WINEDLLOVERRIDES dxvk-log=\$DXVK_LOG_LEVEL \$*" >>"${WORK}/wine.log"
test -z "\$TM2020_FRAMETIME_LOG" || printf '%s\n' "\$TM2020_FRAMETIME_LOG \$TM2020_SLOWCALL_LOG \$*" >>"${WORK}/recorded.log"
SH
cp "${TM2020_RUNTIME}/bin/wine" "${TM2020_RUNTIME}/bin/wineserver"
chmod +x "${TM2020_RUNTIME}/bin/wine" "${TM2020_RUNTIME}/bin/wineserver"
for bits in x32 x64; do
  echo "dxgi ${bits}" >"${TM2020_RUNTIME}/lib/dxvk/${bits}/dxgi.dll"
  echo "d3d11 ${bits}" >"${TM2020_RUNTIME}/lib/dxvk/${bits}/d3d11.dll"
done
mkdir -p "${PREFIX}/drive_c/windows/system32" "${PREFIX}/drive_c/windows/syswow64"
mkdir -p "${PREFIX}/drive_c/Program Files (x86)/Ubisoft/Ubisoft Game Launcher"
touch "${PREFIX}/user.reg" "${PREFIX}/system.reg" "${PREFIX}/drive_c/Program Files (x86)/Ubisoft/Ubisoft Game Launcher/UbisoftConnect.exe"

expect_exit 0 "$TM2020" connect
cmp -s "${TM2020_RUNTIME}/lib/dxvk/x64/d3d11.dll" "${PREFIX}/drive_c/windows/system32/d3d11.dll" ||
  fail 'the 64-bit DXVK is not in system32'
cmp -s "${TM2020_RUNTIME}/lib/dxvk/x32/dxgi.dll" "${PREFIX}/drive_c/windows/syswow64/dxgi.dll" ||
  fail 'the 32-bit DXVK is not in syswow64'
grep -qF 'AppDefaults\UplayWebCore.exe\DllOverrides' "${WORK}/wine.log" || fail 'no DLL override for UplayWebCore.exe'
grep -qF 'AppDefaults\Trackmania.exe\DllOverrides' "${WORK}/wine.log" || fail 'no DLL override for Trackmania.exe'
grep -F 'UbisoftConnect.exe' "${WORK}/wine.log" | grep -qF 'mscoree,mshtml=d' || fail 'Wine can offer to install Mono'
grep -qF 'connect-idle.exe' "${WORK}/wine.log" || fail 'the helper was not started'
LOCAL_STATE="${PREFIX}/drive_c/users/$(id -un)/AppData/Local/Ubisoft Game Launcher/cache/http2/Local State"
readonly LOCAL_STATE
grep -qF '"hardware_acceleration_mode":{"enabled":false}' "$LOCAL_STATE" || fail 'software compositing is not set'

# Connect's own settings stay, and a second start leaves the file alone.
printf '{"browser":{"enabled_labs_experiments":[]},"hardware_acceleration_mode":{"enabled":true}}' >"$LOCAL_STATE"
: >"${WORK}/wine.log"
expect_exit 0 "$TM2020" prepare
grep -qF '"browser":{"enabled_labs_experiments":[]}' "$LOCAL_STATE" || fail "Connect's other settings were lost"
grep -qF '"hardware_acceleration_mode":{"enabled":false}' "$LOCAL_STATE" || fail 'software compositing is not set again'
touch -t 202001010000 "$LOCAL_STATE"
written="$(stat -f %m "$LOCAL_STATE")"
expect_exit 0 "$TM2020" prepare
test "$(stat -f %m "$LOCAL_STATE")" = "$written" || fail 'Local State was written again'
if grep -qF 'UbisoftConnect.exe' "${WORK}/wine.log"; then fail 'prepare started Connect'; fi

# start comes back at once, and Connect starts after it.
: >"${WORK}/wine.log"
expect_exit 0 "$TM2020" start
for _ in 1 2 3 4 5 6 7 8 9 10; do
  grep -qF 'UbisoftConnect.exe' "${WORK}/wine.log" && break
  sleep 0.2
done
grep -qF 'UbisoftConnect.exe' "${WORK}/wine.log" || fail 'start did not start Connect'
grep -F 'UbisoftConnect.exe' "${WORK}/wine.log" | grep -qF 'dxvk-log=warn ' ||
  fail "a start without a recording logged more of DXVK than warnings: $(cat "${WORK}/wine.log")"

# Openplanet goes into the folder that Connect recorded for the game.
expect_exit 2 "$TM2020" openplanet "${WORK}/missing.exe"
touch "${WORK}/OpenplanetNext.exe"
expect_exit 1 "$TM2020" openplanet "${WORK}/OpenplanetNext.exe"
expect_output 'Install Trackmania in Ubisoft Connect or Steam first'
cat >>"${PREFIX}/system.reg" <<'REG'
[Software\\Wow6432Node\\Ubisoft\\Launcher\\Installs\\5595] 1793599005
#time=1dd6a8ef10d5f38
"InstallDir"="C:/users/someone/Games/Trackmania/"
"Language"="en-US"

REG
expect_exit 0 "$TM2020" openplanet "${WORK}/OpenplanetNext.exe"
grep -qF "OpenplanetNext.exe /S /D=C:\\users\\someone\\Games\\Trackmania" "${WORK}/wine.log" ||
  fail "Openplanet's installer did not get the game folder: $(tail -n 1 "${WORK}/wine.log")"

# Dock app bundles for Wine 0012 are created inside the prefix.
test -L "${PREFIX}/.tm2020-dock/trackmania.exe" || fail 'missing trackmania.exe dock bundle symlink'
test -L "${PREFIX}/.tm2020-dock/upc.exe" || fail 'missing upc.exe dock bundle symlink'
test -L "${PREFIX}/.tm2020-dock/Trackmania 2020.app/Contents/MacOS/wine" || fail 'missing Trackmania 2020 dock wine symlink'

# Openplanet is installed automatically by default once Trackmania.exe exists, and reinstalled on game update.
mkdir -p "${PREFIX}/drive_c/users/someone/Games/Trackmania" "${WORK}/op-cdn"
printf 'game-v1' >"${PREFIX}/drive_c/users/someone/Games/Trackmania/Trackmania.exe"
printf '<h1 class="title">\n\t1.29.14\t<small class="has-text-grey">for Trackmania</small>\n</h1>\n<h1 class="title">\n\t1.29.5\t<small>for Trackmania</small>\n</h1>\n' >"${WORK}/op-page.html"
printf 'MZfake-openplanet-installer' >"${WORK}/op-cdn/OpenplanetNext_1.29.14.exe"
rm -f "${TM2020_ROOT}/openplanet.state" "${PREFIX}/drive_c/users/someone/Games/Trackmania/Openplanet.dll"
: >"${WORK}/wine.log"
TM2020_OPENPLANET_PAGE_URL="file://${WORK}/op-page.html" \
  TM2020_OPENPLANET_CDN_BASE="file://${WORK}/op-cdn" \
  expect_exit 0 "$TM2020" connect
grep -qF "OpenplanetNext_1.29.14.exe /S /D=C:\\users\\someone\\Games\\Trackmania" "${WORK}/wine.log" ||
  fail 'connect did not install Openplanet by default when Trackmania.exe exists'
grep -qF 'version=1.29.14' "${TM2020_ROOT}/openplanet.state" || fail 'openplanet.state did not record version'
printf 'game-v2' >"${PREFIX}/drive_c/users/someone/Games/Trackmania/Trackmania.exe"
touch "${PREFIX}/drive_c/users/someone/Games/Trackmania/Openplanet.dll"
: >"${WORK}/wine.log"
TM2020_OPENPLANET_PAGE_URL="file://${WORK}/op-page.html" \
  TM2020_OPENPLANET_CDN_BASE="file://${WORK}/op-cdn" \
  expect_exit 0 "$TM2020" connect
grep -qF "OpenplanetNext_1.29.14.exe /S /D=C:\\users\\someone\\Games\\Trackmania" "${WORK}/wine.log" ||
  fail 'connect did not auto-reinstall Openplanet after Trackmania.exe changed'

# game_dir handles mixed-case registry keys and escaped backslashes (C:\\...), and falls back to Connect's default folder.
cp "${PREFIX}/system.reg" "${WORK}/system.reg.saved"
cat >"${PREFIX}/system.reg" <<'REG'
[Software\\WOW6432Node\\Ubisoft\\Launcher\\Installs\\5595] 1793599005
"installdir"="C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Trackmania\\"

REG
: >"${WORK}/wine.log"
expect_exit 0 "$TM2020" openplanet "${WORK}/OpenplanetNext.exe"
grep -qF 'OpenplanetNext.exe /S /D=C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\games\Trackmania' "${WORK}/wine.log" ||
  fail "escaped-backslash InstallDir not parsed: $(tail -n 1 "${WORK}/wine.log")"

# Fallback to Connect's default folder when system.reg has no 5595 key.
printf 'WINE REGISTRY Version 2\n' >"${PREFIX}/system.reg"
mkdir -p "${PREFIX}/drive_c/Program Files (x86)/Ubisoft/Ubisoft Game Launcher/games/Trackmania"
printf 'game' >"${PREFIX}/drive_c/Program Files (x86)/Ubisoft/Ubisoft Game Launcher/games/Trackmania/Trackmania.exe"
: >"${WORK}/wine.log"
expect_exit 0 "$TM2020" openplanet "${WORK}/OpenplanetNext.exe"
grep -qF 'OpenplanetNext.exe /S /D=C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\games\Trackmania' "${WORK}/wine.log" ||
  fail "default Trackmania folder fallback failed: $(tail -n 1 "${WORK}/wine.log")"

# Fallback to Steam's default folder inside the prefix.
rm -rf "${PREFIX}/drive_c/Program Files (x86)/Ubisoft/Ubisoft Game Launcher/games"
mkdir -p "${PREFIX}/drive_c/Program Files (x86)/Steam/steamapps/common/Trackmania"
printf 'game' >"${PREFIX}/drive_c/Program Files (x86)/Steam/steamapps/common/Trackmania/Trackmania.exe"
: >"${WORK}/wine.log"
expect_exit 0 "$TM2020" openplanet "${WORK}/OpenplanetNext.exe"
grep -qF 'OpenplanetNext.exe /S /D=C:\Program Files (x86)\Steam\steamapps\common\Trackmania' "${WORK}/wine.log" ||
  fail "Steam Trackmania folder fallback failed: $(tail -n 1 "${WORK}/wine.log")"

# Manual TM2020_GAME_DIR override (Unix path inside drive_c).
: >"${WORK}/wine.log"
TM2020_GAME_DIR="${PREFIX}/drive_c/Custom/Trackmania" expect_exit 0 "$TM2020" openplanet "${WORK}/OpenplanetNext.exe"
grep -qF 'OpenplanetNext.exe /S /D=C:\Custom\Trackmania' "${WORK}/wine.log" ||
  fail "TM2020_GAME_DIR override failed: $(tail -n 1 "${WORK}/wine.log")"
mv "${WORK}/system.reg.saved" "${PREFIX}/system.reg"

# On 8 GB Macs, prepare generates dxvk-8gb.conf with reduced device memory and compiler threads.
rm -f "${TM2020_ROOT}/dxvk-8gb.conf"
TM2020_MEM_BYTES=8589934592 expect_exit 0 "$TM2020" prepare
grep -qF 'dxgi.maxDeviceMemory = 2048' "${TM2020_ROOT}/dxvk-8gb.conf" || fail 'missing 8 GB dxgi.maxDeviceMemory'
grep -qF 'dxvk.numCompilerThreads = 2' "${TM2020_ROOT}/dxvk-8gb.conf" || fail 'missing 8 GB dxvk.numCompilerThreads'

# A prefix folder without its registry is left from a first run that failed, so it is set up
# again. A finished one is not.
mkdir -p "$TM2020_CACHE"
touch "${TM2020_CACHE}/UbisoftConnectInstaller.exe"
mv "${PREFIX}/system.reg" "${WORK}/system.reg"
: >"${WORK}/wine.log"
expect_exit 0 "$TM2020" install
grep -qF 'wineboot -i' "${WORK}/wine.log" || fail 'a prefix without its registry was not set up'
mv "${WORK}/system.reg" "${PREFIX}/system.reg"
: >"${WORK}/wine.log"
expect_exit 0 "$TM2020" install
if grep -qF 'wineboot' "${WORK}/wine.log"; then fail 'a finished prefix was set up again'; fi
grep -qF 'UbisoftConnectInstaller.exe /S' "${WORK}/wine.log" || fail "Connect's installer did not run"

# A recording starts Connect with the frame time log, and a recorder that ends without a report
# when Connect closes before the game ever ran. Here the recorder's JavaScript only writes down that it was asked.
readonly LOGS="${TM2020_ROOT}/logs"
mkdir -p "${WORK}/stubs"
printf '#!/bin/sh\nprintf "%%s\\n" "$*" >>"%s/osascript.log"\n' "$WORK" >"${WORK}/stubs/osascript"
chmod +x "${WORK}/stubs/osascript"
expect_exit 2 "$TM2020" start --loud
PATH="${WORK}/stubs:${PATH}" expect_exit 0 "$TM2020" start --record
for _ in 1 2 3 4 5 6 7 8 9 10; do
  grep -qF 'recording has ended' "${LOGS}/diagnostics.log" 2>/dev/null && grep -qF 'UbisoftConnect.exe' "${WORK}/recorded.log" 2>/dev/null &&
    break
  sleep 0.2
done
grep -qF 'session.js monitor' "${WORK}/osascript.log" || fail 'the recorder did not start'
grep -qF "session.tsv ${TM2020_ROOT}/dxvk-cache/Trackmania.dxvk-cache" "${WORK}/osascript.log" ||
  fail "the recorder was not given the shader cache: $(cat "${WORK}/osascript.log")"
grep -qF 'recording has ended' "${LOGS}/diagnostics.log" || fail "the recorder did not end: $(cat "${LOGS}/diagnostics.log")"
if grep -qF 'The report is' "${LOGS}/diagnostics.log"; then fail 'a report was written without the game'; fi
grep -qF "${LOGS}/frametimes.tsv ${LOGS}/slowcalls.tsv C:\\Program Files (x86)" "${WORK}/recorded.log" ||
  fail 'Connect was started without the frame time and slow call logs'
test -f "${LOGS}/frametimes.tsv" || fail 'the frame time log was not made'
# A recording has DXVK log the display modes it sets and restores, unless you chose a level.
grep -F 'UbisoftConnect.exe' "${WORK}/wine.log" | tail -n 1 | grep -qF 'dxvk-log=info ' ||
  fail "a recording started Connect without DXVK's display mode lines: $(tail -n 1 "${WORK}/wine.log")"
: >"${WORK}/wine.log"
DXVK_LOG_LEVEL=none PATH="${WORK}/stubs:${PATH}" expect_exit 0 "$TM2020" start --record
for _ in 1 2 3 4 5 6 7 8 9 10; do
  test "$(grep -c 'recording has ended' "${LOGS}/diagnostics.log")" -ge 2 && grep -qF 'UbisoftConnect.exe' "${WORK}/wine.log" &&
    break
  sleep 0.2
done
grep -F 'UbisoftConnect.exe' "${WORK}/wine.log" | grep -qF 'dxvk-log=none ' ||
  fail "a recording replaced your own DXVK log level: $(cat "${WORK}/wine.log")"

# The recorder samples while the game runs, and the run is over once a game that has drawn frames
# has gone. A shell that calls itself Trackmania.exe stands in for the game, unless the real one is
# running. Given a frame log, it draws a frame into it under its own process id, as Wine does for
# the game. Without one it draws nothing, like the step that starts the game.
milliseconds() {
  osascript -l JavaScript -e 'Date.now()'
}

fake_game() {
  # shellcheck disable=SC2016 # The stand-in's own shell expands these.
  (exec -a 'C:\Games\Trackmania\Trackmania.exe' /bin/sh -c \
    'test -z "$2" || printf "%s\t%s.000\t7000\t20\n" "$$" "$(date +%s)" >>"$2"; sleep "$1"; :' sh "$1" "${2:-}")
}

monitor() {
  TM2020_SAMPLE_SECONDS=0.2 osascript -l JavaScript "${PROJECT}/tools/session.js" monitor "${WORK}/session.tsv" \
    "${WORK}/Trackmania.dxvk-cache"
}

# Runs a game that draws for 2 seconds, and prints how the run ended and how long after the game it did.
record_game() {
  local started ended
  started="$(milliseconds)"
  fake_game 2 "${WORK}/frametimes.tsv" &
  ended="$(monitor)"
  echo "${ended} $(($(milliseconds) - started - 2000))"
}

if ! pgrep -f 'Trackmania\.exe' >/dev/null; then
  # Connect stays open after the game, as it does in play, and can start it again.
  (exec -a 'C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe' /bin/sleep 60) &
  connect=$!
  # Each sample says where Connect's log stood, so that a report counts only the run's errors.
  printf 'before\n' >"${WORK}/connect.log"
  head -c 3000 /dev/zero >"${WORK}/Trackmania.dxvk-cache"
  read -r ended after < <(record_game)
  test "$ended" = closed || fail "a run with Connect still open ended with '${ended}'"
  test "$after" -lt 1500 || fail "the run went on ${after} ms after the game had closed"
  test "$(wc -l <"${WORK}/session.tsv")" -ge 4 || fail "the game was not sampled: $(cat "${WORK}/session.tsv")"
  awk -F '\t' 'NR > 1 && ($2 == "" || $11 == "" || $13 == "" || $14 == "" || $15 == "" || $16 == "" || $17 == "") {exit 1}
    NR > 2 && $18 == "" {exit 1}' "${WORK}/session.tsv" || fail "a sample is missing a column: $(cat "${WORK}/session.tsv")"
  awk -F '\t' -v now="$(date +%s)" 'NR > 1 && ($15 < now - 10 || $15 > now || $19 != 3 || $20 != 7) {exit 1}' \
    "${WORK}/session.tsv" || fail "a sample has the wrong start, shader cache or log size: $(cat "${WORK}/session.tsv")"

  # The step that starts the game closes without having drawn anything, and the game it starts
  # belongs to the same run.
  started="$(milliseconds)"
  { fake_game 1 && sleep 0.6 && fake_game 1.5 "${WORK}/frametimes.tsv"; } &
  ended="$(monitor)"
  took=$(($(milliseconds) - started))
  test "$ended" = closed || fail "the run that started the game ended with '${ended}'"
  test "$took" -ge 3000 || fail "the run ended after ${took} ms, with the step that starts the game"
  test "$(cut -f 14 "${WORK}/session.tsv" | sed 1d | sort -u | wc -l)" -eq 2 ||
    fail "the run doesn't name both processes: $(cat "${WORK}/session.tsv")"
  { kill "$connect" && wait "$connect"; } 2>/dev/null || true

  # With no Windows program left, Connect has closed and the recording is over. Wine of your own,
  # such as Connect's helper from a game you played, keeps it open, so then this is skipped.
  if ! pgrep -x wineserver >/dev/null && ! pgrep -f '^[A-Za-z]:[\/]' >/dev/null; then
    read -r ended after < <(record_game)
    test "$ended" = quit || fail "a run after which nothing was left ended with '${ended}'"

    # Without the game nothing is recorded, and the last run's samples stay.
    cp "${WORK}/session.tsv" "${WORK}/last.tsv"
    test "$(monitor)" = none || fail 'a recording without the game did not say so'
    cmp -s "${WORK}/session.tsv" "${WORK}/last.tsv" || fail "a recording without the game replaced the last run's samples"

    # Connect's helper and the rest of Wine stay for two minutes after Connect has gone, but the
    # recording ends with Connect: at once without the game, and when the game ends if it is
    # still running then. Otherwise starting Connect again in that time gave two recordings.
    (exec -a 'C:\windows\system32\services.exe' /bin/sleep 15) &
    services=$!
    (exec -a 'C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\upc.exe' /bin/sleep 1) &
    started="$(milliseconds)"
    ended="$(monitor)"
    took=$(($(milliseconds) - started))
    test "$ended" = none || fail "a recording in which Connect closed without the game ended with '${ended}'"
    test "$took" -lt 2500 || fail "the recording went on for ${took} ms, after Connect had closed"
    (exec -a 'C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\upc.exe' /bin/sleep 1) &
    read -r ended after < <(record_game)
    test "$ended" = quit || fail "a run during which Connect closed ended with '${ended}'"
    test "$after" -lt 1500 || fail "the run went on ${after} ms after the game had closed"
    { kill "$services" && wait "$services"; } 2>/dev/null || true

    # Each run of the game gets a report and a window of its own, and the recording ends with
    # Connect. Starting the game and then the game itself is one run. The JavaScript runs for real
    # here, and the windows are written down.
    # shellcheck disable=SC2016 # The stand-in expands these when it runs.
    printf '#!/bin/sh\ntest "$1" = -l && exec /usr/bin/osascript "$@"\necho shown >>"%s/windows.log"\n' "$WORK" \
      >"${WORK}/stubs/osascript"
    : >"${LOGS}/diagnostics.log"
    : >"${WORK}/windows.log"
    (exec -a 'C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe' /bin/sleep 30) &
    connect=$!
    PATH="${WORK}/stubs:${PATH}" TM2020_SAMPLE_SECONDS=0.2 expect_exit 0 "$TM2020" start --record
    sleep 1.5
    fake_game 1 && sleep 0.6 && fake_game 1.5 "${LOGS}/frametimes.tsv"
    sleep 1.5
    fake_game 1.5 "${LOGS}/frametimes.tsv"
    sleep 0.5
    { kill "$connect" && wait "$connect"; } 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
      grep -qF 'recording has ended' "${LOGS}/diagnostics.log" && test "$(wc -l <"${WORK}/windows.log")" -ge 2 && break
      sleep 0.4
    done
    test "$(grep -c 'The report is' "${LOGS}/diagnostics.log")" = 2 ||
      fail "two runs of the game did not give two reports: $(cat "${LOGS}/diagnostics.log")"
    test "$(wc -l <"${WORK}/windows.log")" -ge 2 || fail 'a report was not shown'
    grep -qF 'recording has ended' "${LOGS}/diagnostics.log" || fail 'the recording did not end with Connect'
  fi
fi

# The report comes from a recording. Three minutes of the game at 7 ms a frame, with a loading
# screen at the start and two freezes in play, and a few frames from another program. An earlier
# run of the game, with more frames than this one, isn't part of this run's report. Wine names
# the calls that kept the game waiting: one while it started, one in a loading screen, a few in
# play, three threads held up at once, and two during the longer freeze. Names that aren't a
# function's, and kinds it doesn't know, are left out.
awk -v calls="${LOGS}/slowcalls.tsv" 'BEGIN {
  for (i = 0; i < 40000; i++) printf "1111\t%.3f\t16667\t20\n", 1799990000 + i * 0.016667, 16667
  printf "1111\t1799990001.000\t5\tmain\t-\t0\n1111\t1799990100.000\t5\twait\tsleep\t900000\n" > calls
  printf "4242\t1799999990.000\t100\tmain\t-\t0\n4242\t1799999990.100\t100\twait\tsleep\t50000\n" > calls
  printf "4242\t1800000001.000\t101\tserver\t7\t30000\n" > calls
  t = 1800000000
  for (i = 0; i < 25700; i++) {
    dt = i < 10 ? 200000 : i == 10 ? 800000 : i == 8600 ? 80000 : i == 17200 ? 120000 : 7000
    t += dt / 1e6
    printf "4242\t%.3f\t%d\t%d\n", t, dt, (i == 17200 ? 30000 : 20)
    if (i == 12000) {
      printf "4242\t%.3f\t101\tserver\t7\t2500\n4242\t%.3f\t100\tmacos\tmacdrv_get_cursor_position\t1500\n", t, t > calls
      printf "4242\t%.3f\t100\tmacos\t/Users/secret\t1500\n4242\t%.3f\t100\tsecret\tsecret\t1500\n", t, t > calls
    }
    if (i == 17200)
      printf "4242\t%.3f\t100\twait\tlock\t95000\n4242\t%.3f\t100\tserver\t44\t4000\n", t - 0.01, t > calls
    if (i == 20000)
      for (thread = 101; thread <= 103; thread++) printf "4242\t%.3f\t%d\tserver\t7\t20000\n", t, thread > calls
  }
  for (i = 0; i < 50; i++) printf "77\t%.3f\t16000\t10\n", 1800000000 + i, 16000
}' >"${LOGS}/frametimes.tsv"
mkdir -p "${TM2020_RUNTIME}/share/tm2020"
awk 'BEGIN { for (i = 0; i < 50; i++) print (i == 44 ? "get_message" : i == 7 ? "select" : "request_" i) }' \
  >"${TM2020_RUNTIME}/share/tm2020/server-requests.txt"
# Connect's log holds errors from before the run, which aren't counted, and from the run, which
# are, though their words are not to be copied.
{
  echo 'wine: Unhandled page fault on read access to 0000000000000000 at address 0000000140001000 (thread 0124), starting debugger...'
  printf '%s\n' "0010.123:0020:0024:err:module:import_dll Library secret.dll (which is needed by L\"C:\\users\\$(id -un)\\secret.exe\") not found"
} >"${LOGS}/connect.log"
offset="$(wc -c <"${LOGS}/connect.log" | tr -d ' ')"
{
  echo "[mvk-error] VK_ERROR_INITIALIZATION_FAILED: Shader library compile failed (Error code 3): secret ${HOME}"
  echo 'err:   DxvkGraphicsPipeline: Failed to compile pipeline'
  printf '%s\n' "0012.345:0020:0024:err:module:import_dll Library secret.dll (which is needed by L\"C:\\users\\$(id -un)\\secret.exe\") not found"
  echo '0012.400:0020:0028:err:winediag:secret_function secret'
  echo '0012.500:0020:0028:err:winediag:secret_function secret'
  echo 'wine: Unhandled page fault on read access to 0000000000000000 at address 0000000140001000 (thread 0124), starting debugger...'
  echo "fixme:secret:${HOME} err:secret:not at the start"
} >>"${LOGS}/connect.log"
# The game's start, memory and shader cache, with the memory pressure high in the last samples.
awk -v offset="$offset" 'BEGIN {
  print "time\tgame_cpu\twineserver_cpu\tother_wine_cpu\tthreads\ttop_threads\tgpu_device\tgpu_renderer\tgpu_tiler\tmemory_mb\tthermal\tlow_power\tpower\tgame_pid\tgame_started\tmemory_pressure\tswap_mb\tswapped_in_mb\tshader_cache_kb\tconnect_log_bytes"
  for (i = 0; i < 90; i++) printf "%d\t230.0\t8.0\t1.0\t60\t95,30,20\t70\t68\t50\t900\t%d\t0\tac\t4242\t1799999994\t%d\t%d\t%d\t%d\t%d\n",
    1800000000 + i * 2, (i >= 60), (i >= 81 ? 2 : 1), 2048 + i * 10, (i < 30 ? 2 : 0), (i < 45 ? i * 2 : 88), offset
}' >"${LOGS}/session.tsv"
printf 'Trackmania2020-MacOS runtime 9.9.9\nCommit 0123456789abcdef with local changes\n' >"${TM2020_RUNTIME}/build-info.txt"
# The game's folder is the one Connect recorded above. Its settings hold more than the report may show.
mkdir -p "${PREFIX}/drive_c/users/someone/Games/Trackmania" "${PREFIX}/drive_c/users/$(id -un)/Documents/Trackmania/Config"
touch "${PREFIX}/drive_c/users/someone/Games/Trackmania/Openplanet.dll"
cat >"${PREFIX}/drive_c/users/$(id -un)/Documents/Trackmania/Config/Default.json" <<'JSON'
{"Display": {"DisplayMode": "fullscreen", "ScreenSizeFS": "1800 1169", "MaxFps": 150, "Shadows": "high",
  "Adapter": "secret adapter", "Customize": {"nested": "secret"}}, "Account": "secret@example.com"}
JSON
expect_exit 0 "$TM2020" report
expect_output "Launcher      Trackmania2020-MacOS $(cat "${PROJECT}/VERSION")"
expect_output 'Runtime       9.9.9, commit 0123456 with local changes'
expect_output 'Openplanet    installed'
expect_output 'Game settings DisplayMode fullscreen, ScreenSizeFS 1800 1169, MaxFps 150, Shadows high'
expect_output 'Outside loading screens  median 142.9 FPS, 1% low 142.9'
expect_output 'Freezes over 50 ms       2 outside loading screens'
expect_output 'Longest freezes          2:03 120 ms (30 in present), 1:02 80 ms'
expect_output 'Start to first frame     6 s'
expect_output 'Loading and map changes  1: 0:00 2.8 s'
expect_output 'Heat          fair 33% of the time, otherwise nominal'
expect_output 'Memory use    pressure warning 10% of the time, otherwise normal'
expect_output 'Swap          2.0 GB in use at the start, 2.9 GB at most, 60 MB read back during the run'
expect_output 'Shader cache  empty at the start, 88 KB at the end'
expect_output '         58           60  nominal  adapter  loading'
expect_output '          0           28  fair     adapter'
expect_output 'Crashes                         1'
expect_output "Shaders Metal couldn't compile  1"
expect_output "Pipelines DXVK couldn't make    1"
expect_output 'MoltenVK errors                 1'
expect_output 'DXVK errors                     1'
expect_output 'Wine errors                     3 (winediag 2, module 1)'
expect_output 'wineserver, main thread        1 over 1 ms, longest 4.0 ms: get_message 1'
expect_output 'wineserver, other threads      4 over 1 ms, longest 20 ms: select 4'
expect_output 'Mac main thread                1 over 1 ms, longest 1.5 ms: macdrv_get_cursor_position 1'
expect_output 'Main thread waiting            1 over 40 ms, longest 95 ms: lock 1'
expect_output 'wineserver stopped answering   1: 2:22 for 20 ms'
expect_output 'Starting and loading screens   2, longest 50 ms'
expect_output '2:03 120 ms   main thread waited 95 ms (lock), wineserver get_message 4.0 ms on the main thread'
expect_output '1:02 80 ms    no call waited'
expect_output 'game, all threads                    median 230'

# Nothing that names the person or this Mac may get in, whatever the files around it hold.
private=("secret" "/Users/" "$HOME" "$WORK" "$(scutil --get ComputerName 2>/dev/null || true)"
  "$(scutil --get LocalHostName 2>/dev/null || true)"
  "$(ioreg -rd1 -c IOPlatformExpertDevice | sed -n 's/.*"IOPlatformSerialNumber" = "\(.*\)"/\1/p')")
while IFS= read -r serial; do private+=("$serial"); done < <(system_profiler -json SPDisplaysDataType 2>/dev/null |
  sed -n 's/.*"_spdisplays_display-serial-number" : "\(.*\)".*/\1/p')
for text in "${private[@]}"; do
  if test "${#text}" -ge 5 && grep -qF -- "$text" "${WORK}/output"; then fail "the report holds '${text}'"; fi
done
if grep -qwF -- "$(id -un)" "${WORK}/output"; then fail 'the report holds the user name'; fi

echo 'bin/tm2020 tests passed'
