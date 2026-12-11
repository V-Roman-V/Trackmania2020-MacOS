// Records how a play session goes, and writes a report about it that is safe to share.
//
//   osascript -l JavaScript session.js monitor <session.tsv> [shader cache file]   prints closed, quit or none
//   osascript -l JavaScript session.js report <logs folder> <version> <runtime folder> <game folder> <settings file>
//
// monitor records one run of the game. It waits for the game, then samples CPU and GPU use, memory
// pressure and swap, the size of DXVK's shader cache, the thermal state and the power source every
// 2 seconds. It prints closed once the game has closed while Connect still runs, which can start it
// again, quit once no Windows program runs, and none if the game didn't run. It starts session.tsv
// again only when the game starts, so the file keeps the last run until then. The game is started
// by a step that runs as Trackmania.exe too, draws nothing and then starts the game itself, so a
// game that closes without having drawn a frame doesn't end the run. Each sample takes a few ps
// calls, one ioreg call, one pmset call and one sysctl and vm_stat call: about a percent of one
// core, and none of it on the game's threads. TM2020_SAMPLE_SECONDS changes the interval, which the
// tests make short. The frame times come from Wine itself, written to frametimes.tsv in the same
// folder (patches/wine/0009), and so do the calls that kept the game's threads waiting, in
// slowcalls.tsv (patches/wine/0011). Every run of the game adds to those files, and to connect.log,
// where Wine, DXVK and MoltenVK write their errors.
//
// report reads those files, keeping the frames and calls of the game processes that session.tsv
// names and the part of connect.log written during the run, and adds facts about the Mac, the
// runtime and the game's display settings. People attach it to GitHub issues, so each fact comes
// from a field known to hold nothing personal: no names, accounts, serial numbers or file paths.
// connect.log can hold those, so of it the report only counts the lines that match a few known
// errors, and of the calls it keeps only names from Wine's code.
//
// This is JavaScript for osascript, because python3 needs Apple's command line tools.
ObjC.import('Foundation')

const app = Application.currentApplication()
app.includeStandardAdditions = true

const GAME = 'Trackmania.exe'
// Connect's own processes: the one the launcher starts, and the one it hands over to.
const CONNECT = /(^|[\\/])(UbisoftConnect|upc)\.exe(\s|$)/i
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
// A present call this long is worth naming next to a freeze.
const SLOW_PRESENT_US = 1000
// When this many threads wait this long for wineserver at once, it stopped answering.
const STALL_THREADS = 3
const STALL_WAIT_US = 10000
// The longest list of loading screens a report shows.
const MOST_LOADS = 30
const COLUMNS = ['time', 'game_cpu', 'wineserver_cpu', 'other_wine_cpu', 'threads', 'top_threads',
  'gpu_device', 'gpu_renderer', 'gpu_tiler', 'memory_mb', 'thermal', 'low_power', 'power', 'game_pid',
  'game_started', 'memory_pressure', 'swap_mb', 'swapped_in_mb', 'shader_cache_kb', 'connect_log_bytes']
const THERMAL = ['nominal', 'fair', 'serious', 'critical']
// kern.memorystatus_vm_pressure_level
const PRESSURE = {1: 'normal', 2: 'warning', 4: 'critical'}
// The errors the report counts in connect.log. Only the counts get into the report, never the lines.
// A crash is the line Wine writes before it starts its debugger, or the one for a function it lacks.
const LOG_ERRORS = [
  ['Crashes', /^wine: (Unhandled |Call from .* to unimplemented function)/],
  ['GPU lost', /VK_ERROR_DEVICE_LOST|VkDevice after MTLCommandBuffer/],
  ['Out of memory', /VK_ERROR_OUT_OF_(HOST|DEVICE|POOL)_MEMORY|out of memory/i],
  ["Shaders Metal couldn't compile", /compile failed \(Error code|Unable to convert SPIR-V to MSL/],
  ["Pipelines DXVK couldn't make", /Failed to (compile|create) (graphics |compute )?pipeline/],
  ['MoltenVK errors', /^\[mvk-error\]/],
  ['DXVK errors', /^err: {3}/],
]
// Wine's own errors, after the time and process its debug channels may put first. Only the name of
// the channel is kept, which is a word from Wine's source.
const WINE_ERROR = /^(?:\d+\.\d+:)?(?:[0-9a-f]{4,8}:){0,2}err:([a-z0-9_]{1,24}):/
// The most of connect.log the report reads.
const MOST_LOG_BYTES = 64 * 2 ** 20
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

// The size of a file in bytes, or nothing if there is none.
function fileSize(path) {
  const attributes = path === '' ? $() : $.NSFileManager.defaultManager.attributesOfItemAtPathError(path, null)
  return attributes.isNil() ? '' : Number(attributes.fileSize)
}

// The end of a file, from the given byte, as text.
function readFrom(path, offset) {
  const handle = $.NSFileHandle.fileHandleForReadingAtPath(path)
  if (handle.isNil()) return ''
  // A file shorter than the offset was started again since.
  handle.seekToFileOffset(offset <= Number(handle.seekToEndOfFile) ? offset : 0)
  const data = handle.readDataOfLength(MOST_LOG_BYTES)
  handle.closeFile
  // Programs can write bytes that aren't UTF-8, which Latin-1 reads too.
  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding)
  return (text.isNil() ? $.NSString.alloc.initWithDataEncoding(data, $.NSISOLatin1StringEncoding) : text).js
}

// ps prints CPU time as [dd-][hh:]mm:ss.cc.
function seconds(text) {
  const [days, rest] = text.includes('-') ? text.split('-') : ['0', text]
  return rest.split(':').reduce((total, part) => total * 60 + Number(part), 0) + Number(days) * 86400
}

// Maps each pid to its kind, CPU seconds, megabytes, the second it started and whether it is
// Connect, for the game, wineserver and the other Windows programs. Windows programs show their
// Windows path as their command. wineserver is known by its name, since a command that only
// mentions it, like a grep or an editor, is no part of Wine.
function wineProcesses() {
  const found = {}
  const servers = sh('/usr/bin/pgrep -x wineserver').split('\n').filter(Boolean)
  const now = Date.now() / 1000
  for (const line of sh('/bin/ps -axww -o pid=,time=,rss=,etime=,command=').split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(\S+)\s+(\d+)\s+(\S+)\s+(.*)$/)
    if (!match) continue
    const command = match[5]
    let kind
    if (servers.includes(match[1])) kind = 'wineserver'
    else if (/^[A-Za-z]:[\\/]/.test(command)) kind = command.includes(GAME) ? 'game' : 'other'
    else continue
    found[match[1]] = {kind, cpu: seconds(match[2]), megabytes: Math.floor(Number(match[3]) / 1024),
      started: Math.round(now - seconds(match[4])), connect: CONNECT.test(command)}
  }
  return found
}

// The memory pressure macOS reports, the swap in use in megabytes, and how many megabytes have
// been read back from swap since the Mac started.
function memoryState() {
  const text = sh('/usr/sbin/sysctl -n kern.memorystatus_vm_pressure_level vm.swapusage; /usr/bin/vm_stat')
  const lines = text.split('\n')
  const used = (lines[1] || '').match(/used = ([\d.]+)([KMG])/)
  const swapins = text.match(/Swapins:\s+(\d+)/)
  const page = text.match(/page size of (\d+) bytes/)
  return {
    pressure: /^\d$/.test(lines[0]) ? lines[0] : '',
    swap: used ? Math.round(Number(used[1]) * {K: 1 / 1024, M: 1, G: 1024}[used[2]]) : '',
    swappedIn: swapins && page ? Number(swapins[1]) * Number(page[1]) / 2 ** 20 : null,
  }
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

function monitor(path, shaderCache = '') {
  let out = null
  const info = $.NSProcessInfo.processInfo
  const frames = path.replace(/[^/]*$/, 'frametimes.tsv')
  const connectLog = path.replace(/[^/]*$/, 'connect.log')
  const gamePids = []
  let seen = false
  let connectSeen = false
  let ended = 'quit'
  let previous = {}
  let previousTime = Date.now() / 1000
  // Each sample names where connect.log stood when its interval began, so the run's lines start at the first one's.
  let previousLog = fileSize(connectLog)
  let previousSwappedIn = null
  for (;;) {
    delay(INTERVAL)
    const now = Date.now() / 1000
    const processes = wineProcesses()
    const pids = Object.keys(processes)
    const game = pids.filter(pid => processes[pid].kind === 'game')
    const connect = pids.some(pid => processes[pid].connect)
    connectSeen = connectSeen || connect
    // The recording ends with Connect, once the game has gone too. Connect's helper and the rest of
    // Wine stay for two minutes after it, and Connect started again in that time is a new recording.
    if (!pids.length || (connectSeen && !connect && !game.length)) break
    if (!game.length && seen) {
      if (drewFrames(frames, gamePids)) {
        ended = 'closed'
        break
      }
      // Only the step that starts the game has run. The game itself comes next, in the same run.
      seen = false
    }
    if (game.length) {
      if (!out) {
        if (!$(COLUMNS.join('\t') + '\n').writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null))
          throw new Error('Cannot write ' + path)
        out = $.NSFileHandle.fileHandleForWritingAtPath(path)
        out.seekToEndOfFile
      }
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
      const memory = memoryState()
      const swappedIn = memory.swappedIn === null || previousSwappedIn === null ? '' :
        Math.max(0, memory.swappedIn - previousSwappedIn).toFixed(0)
      previousSwappedIn = memory.swappedIn
      // Before the game has made its first shaders, there is no cache yet.
      const cache = shaderCache ? Math.round((fileSize(shaderCache) || 0) / 1024) : ''
      const row = [now.toFixed(1), ...['game', 'wineserver', 'other'].map(kind => (used[kind] / elapsed * 100).toFixed(1)),
        threads.length, threads.slice(0, 6).map(value => value.toFixed(0)).join(','), ...gpuUse(),
        processes[game[0]].megabytes, Number(info.thermalState), info.isLowPowerModeEnabled ? 1 : 0, powerSource(), game[0],
        Math.min(...game.map(pid => processes[pid].started)), memory.pressure, memory.swap, swappedIn, cache, previousLog]
      out.writeData($(row.join('\t') + '\n').dataUsingEncoding($.NSUTF8StringEncoding))
    } else {
      previousSwappedIn = null
    }
    previous = processes
    previousTime = now
    previousLog = fileSize(connectLog)
  }
  if (!out) return 'none'
  out.closeFile
  return ended
}

// The frame times between the given seconds of the program that presented the most frames then,
// among the given ones if there are any, as parallel arrays, and when its first frame came. That
// one has no time of its own.
function frameTimes(path, from, to, pids = []) {
  const byPid = {}
  for (const line of readText(path).split('\n')) {
    const fields = line.split('\t')
    if (fields.length !== 4) continue
    const wall = Number(fields[1])
    const frame = Number(fields[2])
    if (!isFinite(wall) || wall < from || wall > to) continue
    if (pids.length && !pids.includes(fields[0])) continue
    const program = byPid[fields[0]] || (byPid[fields[0]] = {wall: [], frame: [], present: [], first: wall})
    program.first = Math.min(program.first, wall)
    if (!(frame > 0)) continue
    program.wall.push(wall)
    program.frame.push(frame)
    program.present.push(Number(fields[3]) || 0)
  }
  return Object.values(byPid).reduce((best, program) => program.wall.length > best.wall.length ? program : best,
    {wall: [], frame: [], present: [], first: Infinity})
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
  const pressured = rows.filter(row => PRESSURE[row.memory_pressure])
  if (pressured.length) {
    const high = ['warning', 'critical'].map(state => [state, share(pressured, row => PRESSURE[row.memory_pressure] === state)])
      .filter(([, percent]) => percent)
    lines.push(`  Memory use    pressure ${high.length ? high.map(([state, percent]) => `${state} ${percent}% of the time`).join(', ') +
      ', otherwise normal' : 'normal the whole time'}`)
  }
  const swaps = numbers(rows, 'swap_mb')
  if (swaps.length) {
    const gb = megabytes => `${(megabytes / 1024).toFixed(1)} GB`
    lines.push(`  Swap          ${gb(swaps[0])} in use at the start, ${gb(Math.max(...swaps))} at most, ` +
      `${numbers(rows, 'swapped_in_mb').reduce((total, value) => total + value, 0)} MB read back during the run`)
  }
  return lines
}

function softwareFacts(version, runtime, gameFolder, settingsFile, rows) {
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
  // DXVK adds to it each time the game uses shaders it hasn't used before.
  const caches = numbers(rows, 'shader_cache_kb')
  if (caches.length) {
    lines.push(`  Shader cache  ${caches[0] ? `${caches[0]} KB` : 'empty'} at the start, ${caches[caches.length - 1]} KB at the end`)
  }
  return lines
}

function milliseconds(microseconds) {
  return `${(microseconds / 1000).toFixed(microseconds < 10000 ? 1 : 0)} ms`
}

// How many of the given calls there were, the longest, and the names that came most often.
function callSummary(calls, limit) {
  if (!calls.length) return 'none'
  const byName = {}
  for (const call of calls) byName[call.name] = (byName[call.name] || 0) + 1
  const names = Object.entries(byName).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  return `${calls.length} over ${limit}, longest ${milliseconds(Math.max(...calls.map(call => call.us)))}: ` +
    names.slice(0, 4).map(([name, count]) => `${name} ${count}`).join(', ') + (names.length > 4 ? ', and more' : '')
}

// What the game's threads waited for, from slowcalls.tsv (patches/wine/0011): wineserver requests
// and calls for the Mac's main thread over 1 ms, and waits of the game's main thread over 40 ms.
function waitFacts(logs, runtime, pids, found) {
  const lines = ['', 'What the game waited for, while playing']
  const requests = readText(`${runtime}/share/tm2020/server-requests.txt`).split('\n')
  const mainThreads = {}
  const calls = []
  for (const line of readText(`${logs}/slowcalls.tsv`).split('\n')) {
    const fields = line.split('\t')
    if (fields.length !== 6 || !pids.includes(fields[0])) continue
    if (fields[3] === 'main') {
      mainThreads[fields[0]] = fields[2]
      continue
    }
    const end = Number(fields[1])
    const us = Number(fields[5])
    if (!isFinite(end) || !(us >= 0)) continue
    const name = fields[3] === 'server' ? plain(requests[Number(fields[4])], /^[a-z0-9_]{1,40}$/) ||
      `request ${plain(fields[4], /^\d{1,4}$/)}` :
      fields[3] === 'wait' ? plain(fields[4], /^(object|object-timeout|lock|lock-timeout|sleep)$/) :
      fields[3] === 'macos' ? plain(fields[4], /^[-+[\]\w: ]{1,80}$/) : ''
    if (name) calls.push({pid: fields[0], thread: fields[2], kind: fields[3], name, us, start: end - us / 1e6, end})
  }
  if (!Object.keys(mainThreads).length) return [...lines, '  Not recorded. The runtime of this report does not record it.']
  const isMain = call => call.thread === mainThreads[call.pid]
  // Before its first frame, the game is starting.
  const loading = found.loading || []
  const inPlay = calls.filter(call => call.end >= found.start &&
    !loading.some(window => window.from <= call.end && call.end <= window.to))
  const server = inPlay.filter(call => call.kind === 'server')
  lines.push(`  wineserver, main thread        ${callSummary(server.filter(isMain), '1 ms')}`)
  lines.push(`  wineserver, other threads      ${callSummary(server.filter(call => !isMain(call)), '1 ms')}`)
  lines.push(`  Mac main thread                ${callSummary(inPlay.filter(call => call.kind === 'macos'), '1 ms')}`)
  lines.push(`  Main thread waiting            ${callSummary(inPlay.filter(call => call.kind === 'wait'), '40 ms')}`)
  // Requests that all end within a few ms of each other after a long wait were queued behind the same pause.
  const stalls = []
  for (const call of server.filter(call => call.us >= STALL_WAIT_US).sort((a, b) => a.end - b.end)) {
    const last = stalls[stalls.length - 1]
    if (last && call.end - last.end <= 0.005) {
      last.threads.add(call.thread)
      last.us = Math.max(last.us, call.us)
    } else {
      stalls.push({end: call.end, us: call.us, threads: new Set([call.thread])})
    }
  }
  const stopped = stalls.filter(stall => stall.threads.size >= STALL_THREADS)
  lines.push(`  wineserver stopped answering   ${stopped.length ? `${stopped.length}: ` + stopped.slice(0, 10).map(stall =>
    `${clock(stall.end - found.start)} for ${milliseconds(stall.us)}`).join(', ') + (stopped.length > 10 ? ', and more' : '') : 'never'}`)
  const inLoading = calls.length - inPlay.length
  lines.push(`  Starting and loading screens   ${inLoading ? `${inLoading}, longest ${milliseconds(Math.max(...calls
    .filter(call => !inPlay.includes(call)).map(call => call.us)))}` : 'none'}`)
  if (!(found.longest || []).length) return lines
  // A call that overlaps a freeze may be why the game froze.
  lines.push('', 'During the longest freezes')
  for (const [at, frame, , wall] of found.longest) {
    const during = calls.filter(call => call.start < wall && call.end > wall - frame / 1e6)
      .sort((a, b) => b.us - a.us).slice(0, 3).map(call =>
        call.kind === 'wait' ? `main thread waited ${milliseconds(call.us)} (${call.name})` :
        call.kind === 'server' ? `wineserver ${call.name} ${milliseconds(call.us)}${isMain(call) ? ' on the main thread' : ''}` :
        `Mac main thread ${milliseconds(call.us)} for ${call.name}`)
    lines.push(`  ${`${clock(at)} ${(frame / 1000).toFixed(0)} ms`.padEnd(13)} ${during.length ? during.join(', ') : 'no call waited'}`)
  }
  return lines
}

// Counts the errors in connect.log since the run began. The lines themselves stay where they are.
function errorFacts(logs, rows) {
  const path = `${logs}/connect.log`
  const lines = ['', 'Errors logged during the run, as counts']
  if (!exists(path)) return [...lines, '  No log was found.']
  const counts = LOG_ERRORS.map(() => 0)
  const channels = {}
  for (const line of readFrom(path, numbers(rows, 'connect_log_bytes')[0] || 0).split('\n')) {
    LOG_ERRORS.forEach(([, pattern], i) => { if (pattern.test(line)) counts[i]++ })
    const wine = line.match(WINE_ERROR)
    if (wine) channels[wine[1]] = (channels[wine[1]] || 0) + 1
  }
  LOG_ERRORS.forEach(([label], i) => lines.push(`  ${label.padEnd(31)} ${counts[i]}`))
  const named = Object.entries(channels).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  const total = named.reduce((sum, [, count]) => sum + count, 0)
  lines.push(`  ${'Wine errors'.padEnd(31)} ${total}` + (total ? ` (${named.slice(0, 8).map(([channel, count]) =>
    `${channel} ${count}`).join(', ')}${named.length > 8 ? ', and more' : ''})` : ''))
  return lines
}

// Freezes close together are a loading screen or a map change; the rest happen during play. Each
// one lasts from when its first long frame began to when its last one ended, and covers a few
// seconds more on either side.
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
      current = {start: wall - times.frame[i] / 1e6, end: wall, count: 1, stall: times.frame[i] > STALL_US}
      bursts.push(current)
    }
  }
  return bursts.filter(burst => burst.count >= 3 || burst.stall)
    .map(burst => ({start: burst.start, end: burst.end, from: burst.start - BURST_MARGIN, to: burst.end + BURST_MARGIN}))
}

function numbers(rows, key) {
  return rows.map(row => row[key]).filter(value => /^\d+(\.\d+)?$/.test(value || '')).map(Number)
}

// Also hands the loading screens and freezes it found to found, for waitFacts.
function frameFacts(times, rows, found = {}) {
  const lines = []
  const count = times.wall.length
  const start = Math.min(times.first, times.wall[0])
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
    if (times.frame[i] > FREEZE_US) freezes.push([times.wall[i] - start, times.frame[i], times.present[i], times.wall[i]])
  }
  found.start = start
  found.loading = loading
  found.longest = freezes.slice().sort((a, b) => b[1] - a[1]).slice(0, 8)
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
    lines.push(`  Longest freezes          ${found.longest.map(([at, frame, present]) => `${clock(at)} ${(frame / 1000).toFixed(0)} ms` +
      (present >= SLOW_PRESENT_US ? ` (${(present / 1000).toFixed(0)} in present)` : '')).join(', ')}`)
  }
  // The step that starts the game started first.
  const started = Math.min(...numbers(rows, 'game_started'))
  if (started <= start) lines.push(`  Start to first frame     ${(start - started).toFixed(0)} s`)
  const listed = loading.slice(0, MOST_LOADS).map(window =>
    `${clock(Math.max(0, window.start - start))} ${(window.end - window.start).toFixed(1)} s`)
  if (loading.length > MOST_LOADS) listed.push(`and ${loading.length - MOST_LOADS} more`)
  lines.push(`  Loading and map changes  ${loading.length}${listed.length ? ':' : ''}`)
  for (let i = 0; i < listed.length; i += 6) {
    const part = listed.slice(i, i + 6).join(', ')
    if (i) lines.push(`                           ${part}`)
    else lines[lines.length - 1] += ` ${part}`
  }

  lines.push('', 'Each minute', '  minute  median FPS  1% low  freezes  game CPU %  busiest thread %  GPU %  swap-in MB  shaders +KB  heat     power')
  let cacheBefore = numbers(rows.slice(0, 1), 'shader_cache_kb')[0]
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
    const swappedIn = numbers(inMinute, 'swapped_in_mb')
    const caches = numbers(inMinute, 'shader_cache_kb')
    const grown = caches.length && cacheBefore !== undefined ? String(Math.max(0, caches[caches.length - 1] - cacheBefore)) : ''
    if (caches.length) cacheBefore = caches[caches.length - 1]
    lines.push(`  ${clock(minute * 60).padStart(6)}  ${(sortedMinute.length ? fps(percentile(sortedMinute, 0.5)) : '').padStart(10)}` +
      `  ${(sortedMinute.length ? fps(percentile(sortedMinute, 0.99)) : '').padStart(6)}  ${String(frozen).padStart(7)}` +
      `  ${median(row => row.game_cpu === '' ? null : Number(row.game_cpu)).padStart(10)}` +
      `  ${median(row => row.top_threads === '' ? null : Number(row.top_threads.split(',')[0])).padStart(16)}` +
      `  ${median(row => row.gpu_device === '' ? null : Number(row.gpu_device)).padStart(5)}` +
      `  ${(swappedIn.length ? String(swappedIn.reduce((a, b) => a + b, 0)) : '').padStart(10)}  ${grown.padStart(11)}` +
      `  ${heat.padEnd(7)}  ${power.padEnd(7)}` + (loads ? '  loading' : ''))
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
  lines.push('', 'Software', ...softwareFacts(version, runtime, gameFolder, settingsFile, rows))
  lines.push('', 'Frame rate')
  const found = {}
  if (times.wall.length) {
    lines.push(...frameFacts(times, rows, found))
  } else {
    lines.push('  No frame times were recorded. Was the game started from Trackmania 2020 Diagnostics?')
  }
  if (rows.length) lines.push(...usageFacts(rows))
  if (pids.length && times.wall.length) lines.push(...waitFacts(logs, runtime, pids, found))
  lines.push(...errorFacts(logs, rows))
  return lines.join('\n')
}

function run(argv) {
  if (argv[0] === 'monitor' && (argv.length === 2 || argv.length === 3)) return monitor(argv[1], argv[2])
  if (argv[0] === 'report' && argv.length === 6) return report(...argv.slice(1))
  throw new Error('usage: session.js monitor <session.tsv> [shader cache] | report <logs> <version> <runtime> <game folder> <settings>')
}
