// Records how a play session goes, and writes a report about it that is safe to share.
//
//   osascript -l JavaScript session.js monitor <session.tsv>       prints closed or quit
//   osascript -l JavaScript session.js report <logs folder> <version> <runtime folder> <game folder> <settings file>
//
// monitor records one run of the game. It waits for the game, then samples CPU and GPU use, the
// thermal state and the power source every 2 seconds. It prints closed once the game has closed
// while Connect still runs, which can start it again, and quit once no Windows program runs. The
// game is started by a step that runs as Trackmania.exe too, draws nothing and then starts the game
// itself, so a game that closes without having drawn a frame doesn't end the run. Each
// sample takes a few ps calls, one ioreg call and one pmset call: about a percent of one core, and
// none of it on the game's threads. TM2020_SAMPLE_SECONDS changes the interval, which the tests
// make short. The frame times come from Wine itself, written to frametimes.tsv in the same folder
// (patches/wine/0009). Every run of the game adds to that file.
//
// report reads those two files, keeping the frames of the game processes that session.tsv names,
// and adds facts about the Mac, the runtime and the game's display
// settings. People attach it to GitHub issues, so each fact comes from a field known to hold
// nothing personal: no names, accounts, serial numbers or file paths. It never reads connect.log,
// which can hold account details.
//
// This is JavaScript for osascript, because python3 needs Apple's command line tools.
ObjC.import('Foundation')

const app = Application.currentApplication()
app.includeStandardAdditions = true

const GAME = 'Trackmania.exe'
const INTERVAL = Number(env('TM2020_SAMPLE_SECONDS')) || 2
// Sessions recorded before session.tsv named the game's process keep the frames from this many
// intervals around their samples. The game starts drawing within one, and stops within one.
const RUN_MARGIN_INTERVALS = 5
// The first samples are the game starting up, which is mostly loading.
const STARTUP_SAMPLES = 15
// A frame this long is a freeze you notice, and this long a loading screen.
const FREEZE_US = 50000
const STALL_US = 500000
// Freezes closer together than this many seconds are one loading screen or map change, which also
// covers this many seconds around it.
const BURST_GAP = 2
const BURST_MARGIN = 3
const COLUMNS = ['time', 'game_cpu', 'wineserver_cpu', 'other_wine_cpu', 'threads', 'top_threads',
  'gpu_device', 'gpu_renderer', 'gpu_tiler', 'memory_mb', 'thermal', 'low_power', 'power', 'game_pid']
const THERMAL = ['nominal', 'fair', 'serious', 'critical']
// The game's display settings that change the frame rate. Nothing else in its settings is read.
const DISPLAY_SETTINGS = ['DisplayMode', 'ScreenSizeFS', 'ScreenSizeWin', 'MaxFps', 'DisplaySync',
  'TripleBuffer', 'Preset', 'Antialiasing', 'DeferredAA', 'Shadows', 'ShaderQuality', 'TexturesQuality',
  'GeometryQuality', 'FilterAnisoQ', 'ReflectEverywhere', 'WaterReflect', 'VehicleReflect', 'FxBloomHdr',
  'FxMotionBlur', 'FxBlur', 'LM Quality', 'AsyncRender', 'MultiThread', 'ThreadCountMax']

function env(name) {
  const value = $.NSProcessInfo.processInfo.environment.objectForKey(name)
  return value.isNil() ? '' : value.js
}

function sh(command) {
  try {
    return app.doShellScript(command, {alteringLineEndings: false})
  } catch (error) {
    return ''
  }
}

function readText(path) {
  const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null)
  return text.isNil() ? '' : text.js
}

function exists(path) {
  return path !== '' && $.NSFileManager.defaultManager.fileExistsAtPath(path)
}

// ps prints CPU time as [dd-][hh:]mm:ss.cc.
function seconds(text) {
  const [days, rest] = text.includes('-') ? text.split('-') : ['0', text]
  return rest.split(':').reduce((total, part) => total * 60 + Number(part), 0) + Number(days) * 86400
}

// Maps each pid to its kind, CPU seconds and megabytes, for the game, wineserver and the other Windows programs.
// Windows programs show their Windows path as their command. wineserver is known by its name, since
// a command that only mentions it, like a grep or an editor, is no part of Wine.
function wineProcesses() {
  const found = {}
  const servers = sh('/usr/bin/pgrep -x wineserver').split('\n').filter(Boolean)
  for (const line of sh('/bin/ps -axww -o pid=,time=,rss=,command=').split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/)
    if (!match) continue
    const command = match[4]
    let kind
    if (servers.includes(match[1])) kind = 'wineserver'
    else if (/^[A-Za-z]:[\\/]/.test(command)) kind = command.includes(GAME) ? 'game' : 'other'
    else continue
    found[match[1]] = {kind, cpu: seconds(match[2]), megabytes: Math.floor(Number(match[3]) / 1024)}
  }
  return found
}

// The CPU use of each of the game's threads, largest first.
function threadUse(pid) {
  const percents = []
  for (const line of sh(`/bin/ps -M -p ${pid}`).split('\n').slice(1)) {
    const match = line.match(/\s(\d+\.\d+)\s+[A-Z]/)
    if (match) percents.push(Number(match[1]))
  }
  return percents.sort((a, b) => b - a)
}

function gpuUse() {
  const text = sh('/usr/sbin/ioreg -r -d 1 -w 0 -c IOAccelerator')
  return ['Device', 'Renderer', 'Tiler'].map(name => {
    const match = text.match(new RegExp(`"${name} Utilization %"\\s*=\\s*(\\d+)`))
    return match ? match[1] : ''
  })
}

// Whether any of these processes has drawn a frame. Wine writes a process's last frames when it exits,
// so once the process has gone, this is final.
function drewFrames(frames, pids) {
  if (!pids.length) return false
  const file = `'${frames.replace(/'/g, "'\\''")}'`
  return sh(`/usr/bin/grep -q -m 1 -E '^(${pids.join('|')})\t' ${file} && echo drew`).trim() === 'drew'
}

function powerSource() {
  const match = sh('/usr/bin/pmset -g ps').match(/drawing from '(\w+)/)
  return match ? match[1].toLowerCase() : ''
}

function monitor(path) {
  if (!$(COLUMNS.join('\t') + '\n').writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null))
    throw new Error('Cannot write ' + path)
  const out = $.NSFileHandle.fileHandleForWritingAtPath(path)
  out.seekToEndOfFile
  const info = $.NSProcessInfo.processInfo
  const frames = path.replace(/[^/]*$/, 'frametimes.tsv')
  const gamePids = []
  let seen = false
  let ended = 'quit'
  let previous = {}
  let previousTime = Date.now() / 1000
  for (;;) {
    delay(INTERVAL)
    const now = Date.now() / 1000
    const processes = wineProcesses()
    const pids = Object.keys(processes)
    const game = pids.filter(pid => processes[pid].kind === 'game')
    if (!pids.length) break
    if (!game.length && seen) {
      if (drewFrames(frames, gamePids)) {
        ended = 'closed'
        break
      }
      // Only the step that starts the game has run. The game itself comes next, in the same run.
      seen = false
    }
    if (game.length) {
      seen = true
      for (const pid of game) if (!gamePids.includes(pid)) gamePids.push(pid)
      const used = {game: 0, wineserver: 0, other: 0}
      for (const pid of pids) {
        const process = processes[pid]
        // A program that started since the last sample counts from zero.
        const before = previous[pid] ? previous[pid].cpu : process.cpu
        used[process.kind] += Math.max(0, process.cpu - before)
      }
      const elapsed = now - previousTime
      const threads = threadUse(game[0])
      const row = [now.toFixed(1), ...['game', 'wineserver', 'other'].map(kind => (used[kind] / elapsed * 100).toFixed(1)),
        threads.length, threads.slice(0, 6).map(value => value.toFixed(0)).join(','), ...gpuUse(),
        processes[game[0]].megabytes, Number(info.thermalState), info.isLowPowerModeEnabled ? 1 : 0, powerSource(), game[0]]
      out.writeData($(row.join('\t') + '\n').dataUsingEncoding($.NSUTF8StringEncoding))
    }
    previous = processes
    previousTime = now
  }
  out.closeFile
  return ended
}

// The frame times between the given seconds of the program that presented the most frames then,
// among the given ones if there are any, as parallel arrays.
function frameTimes(path, from, to, pids = []) {
  const byPid = {}
  for (const line of readText(path).split('\n')) {
    const fields = line.split('\t')
    if (fields.length !== 4) continue
    const wall = Number(fields[1])
    const frame = Number(fields[2])
    if (!(frame > 0) || !isFinite(wall) || wall < from || wall > to) continue
    if (pids.length && !pids.includes(fields[0])) continue
    const program = byPid[fields[0]] || (byPid[fields[0]] = {wall: [], frame: [], present: []})
    program.wall.push(wall)
    program.frame.push(frame)
    program.present.push(Number(fields[3]) || 0)
  }
  return Object.values(byPid).reduce((best, program) => program.wall.length > best.wall.length ? program : best,
    {wall: [], frame: [], present: []})
}

function sessionRows(path) {
  const lines = readText(path).split('\n').filter(line => line !== '')
  if (lines.length < 2) return []
  const columns = lines[0].split('\t')
  return lines.slice(1).map(line => {
    const fields = line.split('\t')
    const row = {}
    columns.forEach((column, i) => { row[column] = fields[i] === undefined ? '' : fields[i] })
    return row
  })
}

// The frame time below which the given share of frames is, in microseconds.
function percentile(sorted, share) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]
}

function sortedNumbers(values) {
  return Float64Array.from(values).sort()
}

function fps(microseconds) {
  return (1e6 / microseconds).toFixed(1)
}

function frameRate(frames) {
  const sorted = sortedNumbers(frames)
  if (!sorted.length) return 'no frames'
  return `median ${fps(percentile(sorted, 0.5))} FPS, 1% low ${fps(percentile(sorted, 0.99))}, ` +
    `0.1% low ${fps(percentile(sorted, 0.999))} (${sorted.length} frames)`
}

function describe(values) {
  const sorted = sortedNumbers(values)
  return `median ${percentile(sorted, 0.5).toFixed(0)}, low 10% ${percentile(sorted, 0.1).toFixed(0)}, ` +
    `high ${sorted[sorted.length - 1].toFixed(0)}`
}

function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
}

function localTime(seconds) {
  const date = new Date(seconds * 1000)
  const two = number => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}

// Keeps a value only if it looks like what the field should hold, so nothing unexpected gets in.
function plain(value, pattern = /^[\w .,:@()+\-]{1,60}$/) {
  const text = String(value === undefined || value === null ? '' : value).trim()
  return pattern.test(text) ? text : ''
}

function macFacts(rows) {
  const sysctl = name => plain(sh(`/usr/sbin/sysctl -n ${name} 2>/dev/null`))
  const lines = []
  let hardware = {}
  let graphics = []
  try {
    hardware = JSON.parse(sh('/usr/sbin/system_profiler -json SPHardwareDataType')).SPHardwareDataType[0] || {}
  } catch (error) {}
  try {
    graphics = JSON.parse(sh('/usr/sbin/system_profiler -json SPDisplaysDataType')).SPDisplaysDataType || []
  } catch (error) {}

  const model = sysctl('hw.model')
  const name = plain(hardware.machine_name)
  lines.push(`  Model         ${name ? `${name} (${model})` : model}`)
  const levels = []
  for (let level = 0; level < 4; level++) {
    const count = sysctl(`hw.perflevel${level}.physicalcpu`)
    if (!count) break
    levels.push(`${count} ${sysctl(`hw.perflevel${level}.name`)}`.trim())
  }
  const gpuCores = graphics.map(gpu => plain(gpu.sppci_cores, /^\d{1,3}$/)).filter(Boolean)
  lines.push(`  Chip          ${sysctl('machdep.cpu.brand_string')}, ${sysctl('hw.physicalcpu')} CPU cores` +
    (levels.length > 1 ? ` (${levels.join(', ')})` : '') + (gpuCores.length ? `, ${gpuCores.join(' + ')} GPU cores` : ''))
  lines.push(`  Memory        ${Math.round(Number(sysctl('hw.memsize')) / 2 ** 30)} GB`)
  lines.push(`  macOS         ${plain(sh('/usr/bin/sw_vers -productVersion'))} (${plain(sh('/usr/bin/sw_vers -buildVersion'))})`)
  const displays = []
  for (const gpu of graphics) {
    for (const display of gpu.spdisplays_ndrvs || []) {
      const parts = [display.spdisplays_connection_type === 'spdisplays_internal' ? 'built-in' : 'external']
      const pixels = plain(display._spdisplays_pixels, /^\d+ x \d+$/)
      const looks = plain(display._spdisplays_resolution, /^\d+ x \d+( @ [\d.]+ ?Hz)?$/)
      if (pixels) parts.push(`${pixels} pixels`)
      if (looks) parts.push(`looks like ${looks}`)
      if (display.spdisplays_main === 'spdisplays_yes') parts.push('main')
      displays.push(parts.join(', '))
    }
  }
  displays.forEach((display, i) => lines.push(`  ${i ? '             ' : 'Displays     '} ${display}`))

  // Sessions recorded before these columns existed fall back to how the Mac is now.
  const info = $.NSProcessInfo.processInfo
  const share = (list, test) => Math.round(list.filter(test).length * 100 / list.length)
  const powered = rows.filter(row => row.power)
  const battery = powered.length ? share(powered, row => row.power === 'battery') : (powerSource() === 'battery' ? 100 : 0)
  const lowPower = powered.length ? share(powered, row => row.low_power === '1') : (info.isLowPowerModeEnabled ? 100 : 0)
  lines.push(`  Power         ${battery === 0 ? 'on power adapter' : battery === 100 ? 'on battery' : `on battery ${battery}% of the time`}, ` +
    `Low Power Mode ${lowPower === 0 ? 'off' : lowPower === 100 ? 'on' : `on ${lowPower}% of the time`}`)
  const heated = rows.filter(row => row.thermal)
  if (heated.length) {
    const hot = THERMAL.slice(1).map((state, i) => [state, share(heated, row => Number(row.thermal) === i + 1)])
      .filter(([, percent]) => percent)
    lines.push(`  Heat          ${hot.length ? hot.map(([state, percent]) => `${state} ${percent}% of the time`).join(', ') +
      ', otherwise nominal' : 'nominal the whole time'}`)
  }
  return lines
}

function softwareFacts(version, runtime, gameFolder, settingsFile) {
  const lines = [`  Launcher      Trackmania2020-MacOS ${plain(version)}`]
  const info = readText(`${runtime}/build-info.txt`).split('\n')
  const built = plain((info[0] || '').replace(/^Trackmania2020-MacOS runtime /, ''))
  const commit = (info[1] || '').match(/^Commit ([0-9a-f]{7})[0-9a-f]*( with local changes)?$/)
  lines.push(`  Runtime       ${built || 'unknown'}${commit ? `, commit ${commit[1]}${commit[2] || ''}` : ''}`)
  lines.push(`  Openplanet    ${gameFolder === '' ? 'unknown, the game is not installed' :
    exists(`${gameFolder}/Openplanet.dll`) ? 'installed' : 'not installed'}`)
  let display = null
  try {
    display = JSON.parse(readText(settingsFile)).Display
  } catch (error) {}
  if (display) {
    const settings = DISPLAY_SETTINGS.filter(key => typeof display[key] !== 'object').map(key => [key, plain(display[key])])
      .filter(([, value]) => value !== '')
    for (let i = 0; i < settings.length; i += 4) {
      lines.push(`  ${i ? '             ' : 'Game settings'} ${settings.slice(i, i + 4).map(([key, value]) => `${key} ${value}`).join(', ')}`)
    }
  } else {
    lines.push('  Game settings unknown, the game has not saved any yet')
  }
  return lines
}

// Freezes close together are a loading screen or a map change; the rest happen during play.
function findLoading(times) {
  const bursts = []
  let current = null
  for (let i = 0; i < times.wall.length; i++) {
    if (times.frame[i] <= FREEZE_US) continue
    const wall = times.wall[i]
    if (current && wall - current.end <= BURST_GAP) {
      current.end = wall
      current.count++
      current.stall = current.stall || times.frame[i] > STALL_US
    } else {
      current = {start: wall, end: wall, count: 1, stall: times.frame[i] > STALL_US}
      bursts.push(current)
    }
  }
  return bursts.filter(burst => burst.count >= 3 || burst.stall)
    .map(burst => ({from: burst.start - BURST_MARGIN, to: burst.end + BURST_MARGIN}))
}

function frameFacts(times, rows) {
  const lines = []
  const count = times.wall.length
  const start = times.wall[0]
  const loading = findLoading(times)
  const isLoading = wall => loading.some(window => window.from <= wall && wall <= window.to)
  const whole = []
  const steady = []
  const freezes = []
  // One pass also sorts the frames into minutes, for the table below.
  const buckets = []
  for (let i = 0; i < count; i++) {
    const minute = Math.floor((times.wall[i] - start) / 60)
    const bucket = buckets[minute] || (buckets[minute] = {frames: [], frozen: 0, loading: false})
    const load = isLoading(times.wall[i])
    if (times.frame[i] > STALL_US || load) bucket.loading = true
    if (times.frame[i] > STALL_US) continue
    whole.push(times.frame[i])
    bucket.frames.push(times.frame[i])
    if (times.frame[i] > FREEZE_US) bucket.frozen++
    if (load) continue
    steady.push(times.frame[i])
    if (times.frame[i] > FREEZE_US) freezes.push([times.wall[i] - start, times.frame[i]])
  }
  const minutes = (times.wall[count - 1] - start) / 60
  const sorted = sortedNumbers(whole)
  const presents = sortedNumbers(times.present)
  const ms = value => (value / 1000).toFixed(2)
  lines.push(`  Outside loading screens  ${frameRate(steady)}`)
  lines.push(`  Whole session            ${frameRate(whole)}`)
  if (sorted.length) {
    lines.push(`  Frame time (ms)          p50 ${ms(percentile(sorted, 0.5))}, p95 ${ms(percentile(sorted, 0.95))}, ` +
      `p99 ${ms(percentile(sorted, 0.99))}, p99.9 ${ms(percentile(sorted, 0.999))}`)
    lines.push(`  Present call (ms)        p50 ${ms(percentile(presents, 0.5))}, p99 ${ms(percentile(presents, 0.99))}, ` +
      `max ${ms(presents[presents.length - 1])}`)
  }
  lines.push(`  Freezes over 50 ms       ${freezes.length} outside loading screens` +
    (minutes >= 1 ? `, ${(freezes.length / minutes).toFixed(1)} per minute` : ''))
  if (freezes.length) {
    const longest = freezes.slice().sort((a, b) => b[1] - a[1]).slice(0, 8)
    lines.push(`  Longest freezes          ${longest.map(([at, frame]) => `${clock(at)} ${(frame / 1000).toFixed(0)} ms`).join(', ')}`)
  }
  lines.push(`  Loading and map changes  ${loading.length}${loading.length ?
    `, at ${loading.map(window => clock(Math.max(0, window.from + BURST_MARGIN - start))).join(', ')}` : ''}`)

  lines.push('', 'Each minute', '  minute  median FPS  1% low  freezes  game CPU %  busiest thread %  GPU %  heat     power')
  for (let minute = 0; minute < buckets.length; minute++) {
    const from = start + minute * 60
    const {frames, frozen, loading: loads} = buckets[minute] || {frames: [], frozen: 0, loading: false}
    const inMinute = rows.filter(row => Number(row.time) >= from && Number(row.time) < from + 60)
    const median = key => {
      const values = inMinute.map(key).filter(value => value !== null && isFinite(value))
      return values.length ? percentile(sortedNumbers(values), 0.5).toFixed(0) : ''
    }
    const sortedMinute = sortedNumbers(frames)
    const heated = inMinute.filter(row => row.thermal)
    const heat = heated.length ? THERMAL[Math.max(...heated.map(row => Number(row.thermal) || 0))] || '' : ''
    const powered = inMinute.filter(row => row.power)
    const power = powered.some(row => row.power === 'battery') ? 'battery' : powered.length ? 'adapter' : ''
    lines.push(`  ${clock(minute * 60).padStart(6)}  ${(sortedMinute.length ? fps(percentile(sortedMinute, 0.5)) : '').padStart(10)}` +
      `  ${(sortedMinute.length ? fps(percentile(sortedMinute, 0.99)) : '').padStart(6)}  ${String(frozen).padStart(7)}` +
      `  ${median(row => row.game_cpu === '' ? null : Number(row.game_cpu)).padStart(10)}` +
      `  ${median(row => row.top_threads === '' ? null : Number(row.top_threads.split(',')[0])).padStart(16)}` +
      `  ${median(row => row.gpu_device === '' ? null : Number(row.gpu_device)).padStart(5)}  ${heat.padEnd(7)}  ${power.padEnd(7)}` +
      (loads ? '  loading' : ''))
  }
  return lines
}

function usageFacts(rows) {
  const lines = ['', 'CPU and GPU, in % of one core or % of the GPU']
  const playing = rows.slice(STARTUP_SAMPLES).length ? rows.slice(STARTUP_SAMPLES) : rows
  for (const [key, label] of [['game_cpu', 'game, all threads'], ['wineserver_cpu', 'wineserver'],
    ['other_wine_cpu', 'Connect and other Windows programs'], ['gpu_device', 'GPU, device'],
    ['gpu_renderer', 'GPU, renderer'], ['gpu_tiler', 'GPU, tiler']]) {
    const values = playing.map(row => row[key]).filter(value => value !== '' && value !== undefined).map(Number)
    if (values.length) lines.push(`  ${label.padEnd(36)} ${describe(values)}`)
  }
  for (let rank = 0; rank < 3; rank++) {
    const values = playing.map(row => (row.top_threads || '').split(',')[rank]).filter(value => value).map(Number)
    if (values.length) lines.push(`  ${`busiest game thread #${rank + 1}`.padEnd(36)} ${describe(values)}`)
  }
  const last = playing[playing.length - 1]
  lines.push(`  Game threads ${plain(last.threads)}, memory ${plain(last.memory_mb)} MB`)
  return lines
}

function report(logs, version, runtime, gameFolder, settingsFile) {
  const rows = sessionRows(`${logs}/session.tsv`)
  const pids = [...new Set(rows.map(row => row.game_pid).filter(Boolean))]
  const margin = RUN_MARGIN_INTERVALS * INTERVAL
  const times = pids.length ? frameTimes(`${logs}/frametimes.tsv`, -Infinity, Infinity, pids) : rows.length ?
    frameTimes(`${logs}/frametimes.tsv`, Number(rows[0].time) - margin, Number(rows[rows.length - 1].time) + margin) :
    frameTimes(`${logs}/frametimes.tsv`, -Infinity, Infinity)
  const lines = ['Trackmania 2020 on Mac: diagnostics report']
  if (times.wall.length) {
    lines.push(`Recorded ${localTime(times.wall[0])}, with the game running for ` +
      `${((times.wall[times.wall.length - 1] - times.wall[0]) / 60).toFixed(1)} minutes.`)
  } else if (rows.length) {
    lines.push(`Recorded ${localTime(Number(rows[0].time))}.`)
  }
  lines.push('', 'This file holds nothing personal: no name, account, serial number or file path.',
    'It leaves this Mac only if you attach it somewhere yourself.')
  lines.push('', 'Mac', ...macFacts(rows))
  lines.push('', 'Software', ...softwareFacts(version, runtime, gameFolder, settingsFile))
  lines.push('', 'Frame rate')
  if (times.wall.length) {
    lines.push(...frameFacts(times, rows))
  } else {
    lines.push('  No frame times were recorded. Was the game started from Trackmania 2020 Diagnostics?')
  }
  if (rows.length) lines.push(...usageFacts(rows))
  return lines.join('\n')
}

function run(argv) {
  if (argv[0] === 'monitor' && argv.length === 2) return monitor(argv[1])
  if (argv[0] === 'report' && argv.length === 6) return report(...argv.slice(1))
  throw new Error('usage: session.js monitor <session.tsv> | report <logs> <version> <runtime> <game folder> <settings>')
}
