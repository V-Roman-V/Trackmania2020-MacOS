# Diagnostics

Trackmania 2020 Diagnostics records how the game runs on your Mac and writes a short report about it. Reports from different Macs show what works, and what to fix next.

## Make a report

1. Quit Trackmania and Ubisoft Connect.
2. Open **Trackmania 2020 Diagnostics** from your Applications folder. Connect opens as usual.
3. Play for 5 to 10 minutes. Online, offline, any map.
4. Quit the game. A few seconds later a window says the report is ready.
5. Choose **Share on GitHub**. A [new "How it runs on my Mac" issue](https://github.com/V-Roman-V/Trackmania2020-MacOS/issues/new?template=how-it-runs.yml) opens in your browser, and Finder shows the report. Drag the file into the issue's text box.

**Show in Finder** only shows the file, and **Close** leaves it in the logs folder for later. If you start the game again from Connect, that run is recorded too, with a report of its own. The recording ends when you quit Connect.

The report is a plain text file named like `trackmania-diagnostics-2026-12-07-012345.txt`, in `~/Games/TM2020/logs`. You can open it and read it before you share it.

## What the report holds

- **Your Mac:** its model (such as MacBook Pro, Mac17,9), chip and number of cores, memory, macOS version, and each display's resolution and refresh rate.
- **Power, heat and memory:** whether the Mac ran on battery or Low Power Mode, whether macOS reported it as warm or short of memory, and how much swap it used.
- **Software:** the version of this project and its runtime, whether Openplanet is installed, and how much the shader cache grew.
- **The game's display settings:** display mode, resolution, frame rate limit and graphics quality. Only these are read from the game's settings.
- **How the game ran:** frame rate, how often and how long it froze, how long the game took to start and each map to load, and CPU and GPU use, for the whole session and for each minute.
- **What the game waited for:** which of Wine's calls kept the game's threads waiting, by the names they have in Wine's code, and which of them came during the longest freezes.
- **Errors, as counts:** how many crashes, lost GPUs, shaders that failed to compile and other known errors Wine, DXVK and MoltenVK logged during the run. Only the numbers, never the messages.

## What it never holds

No name, Ubisoft account, email, serial number, computer name, network details or file paths. Connect's log can contain account details, so the report only counts the lines in it that match a few known errors, and copies none of them. Mac facts come from a fixed list of fields, and the tests check that the report holds none of the serial numbers, names or paths on the Mac they run on.

Nothing is sent anywhere. The report leaves your Mac only if you attach it somewhere yourself.

## What recording costs

About 1% of one CPU core, none of it on the game's own threads: a look at the running programs and memory every 2 seconds, and a timestamp for each frame the game draws. You won't notice it in the frame rate.

## For developers

From a checkout, `bin/tm2020 diag` starts Connect with a recording and waits until it closes, and `bin/tm2020 start --record` is what the Diagnostics app runs. `bin/tm2020 report` prints the report of the last recording again. `TM2020_TRACE=+channel` adds Wine debug channels to `connect.log` during a recording. A recording also logs DXVK at the `info` level, unless `DXVK_LOG_LEVEL` is set, so `connect.log` shows each display mode the game sets and restores.

A recording leaves these files in `~/Games/TM2020/logs`:

| File | What it holds |
| --- | --- |
| `frametimes.tsv` | One line per frame from Wine's Vulkan present (patch 0009): process id, wall time in seconds, time since the last frame and time spent in the present call, in microseconds. Every run of the game while Connect is open adds to it |
| `session.tsv` | One line every 2 seconds during the last run of the game: CPU use of the game, wineserver and other Windows programs in % of one core, the game's thread count and busiest threads, GPU use, the game's memory, thermal state (0 nominal to 3 critical), Low Power Mode, power source, the game's process id, when the run's first `Trackmania.exe` started, memory pressure (1 normal, 2 warning, 4 critical), swap in use and read back since the last line in MB, the size of DXVK's shader cache in KB, and how long `connect.log` was when the line's 2 seconds began |
| `slowcalls.tsv` | One line for each call that kept a thread of a Wine program waiting (patch 0011): process id, wall time in seconds when it ended, Windows thread id, kind, name and how long it took in microseconds. `server` is a wineserver request over 1 ms, named by its number in the runtime's `share/tm2020/server-requests.txt`. `wait` is a wait of the main thread over 40 ms: `object` through wineserver, `lock` for a lock or condition variable, `sleep`, and `-timeout` when it ran out. `macos` is a call over 1 ms that waited for the Mac's main thread, named by the function in winemac.drv that made it. `main` names each process's main thread |
| `diagnostics.log` | What the recorder did |
| `trackmania-diagnostics-*.txt` | The reports, one for each run of the game. Each keeps the frames of the game processes its run names |

Connect starts the game through a short step that also runs as `Trackmania.exe` but draws nothing. A `Trackmania.exe` that closes without having drawn a frame doesn't end the run, so the step and the game it starts are one run. A game that has drawn frames ends the run as soon as it closes.

The report counts freezes over 50 ms that come in bursts, three or more within 2 seconds or one over 500 ms, as a loading screen or map change, together with 3 seconds around them. "Outside loading screens" is everything else. The time it gives for each one runs from the start of its first long frame to the end of its last. A 1% low is the frame rate of the frame at the 99th percentile of frame times. "Start to first frame" runs from the start of the step that starts the game. A freeze whose present call took 1 ms or more names that time, which points at Metal or the display rather than the game.

The shader cache, `~/Games/TM2020/dxvk-cache/Trackmania.dxvk-cache`, grows each time the game uses shaders DXVK hasn't seen before, and those first uses freeze. Swap read back while the game runs means the Mac ran short of memory, which also freezes.

Of `connect.log`, the report reads only what was written during the run, and counts lines: `wine: Unhandled` and `to unimplemented function` as crashes, `VK_ERROR_DEVICE_LOST` as a lost GPU, `VK_ERROR_OUT_OF_*_MEMORY` and `out of memory`, MoltenVK's `compile failed (Error code` and `Unable to convert SPIR-V to MSL` as shaders Metal couldn't compile, DXVK's `Failed to compile pipeline` and `Failed to create pipeline`, and every `[mvk-error]` and DXVK `err:` line. Wine's own `err:` lines are counted by debug channel. A few `winediag`, `ole` and `combase` errors are usual and harmless.

"What the game waited for" sorts those calls of the game into ones on its main thread and on others, while playing: after the first frame and outside loading screens. A freeze in "During the longest freezes" lists the calls that overlapped it. A wineserver request that takes over 1 ms, when it usually takes about 10 µs, means wineserver was busy with another program or wasn't running. "wineserver stopped answering" names the moments when three or more threads waited 10 ms or more for it at once, which holds up the game even when the frame stays under 50 ms. A long wait of the main thread means it waited for another thread. A freeze with no call means the game, or Rosetta translating code the game hadn't run yet, was working.

[tools/session.js](../tools/session.js) does the recording and the report.
