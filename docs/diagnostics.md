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
- **Power and heat:** whether the Mac ran on battery or Low Power Mode, and whether macOS reported it as warm.
- **Software:** the version of this project and its runtime, and whether Openplanet is installed.
- **The game's display settings:** display mode, resolution, frame rate limit and graphics quality. Only these are read from the game's settings.
- **How the game ran:** frame rate, how often and how long it froze, loading screens, and CPU and GPU use, for the whole session and for each minute.

## What it never holds

No name, Ubisoft account, email, serial number, computer name, network details or file paths. The report doesn't read Connect's log, which can contain account details. Mac facts come from a fixed list of fields, and the tests check that the report holds none of the serial numbers, names or paths on the Mac they run on.

Nothing is sent anywhere. The report leaves your Mac only if you attach it somewhere yourself.

## What recording costs

About 1% of one CPU core, none of it on the game's own threads: a look at the running programs every 2 seconds, and a timestamp for each frame the game draws. You won't notice it in the frame rate.

## For developers

From a checkout, `bin/tm2020 diag` starts Connect with a recording and waits until it closes, and `bin/tm2020 start --record` is what the Diagnostics app runs. `bin/tm2020 report` prints the report of the last recording again. `TM2020_TRACE=+channel` adds Wine debug channels to `connect.log` during a recording.

A recording leaves these files in `~/Games/TM2020/logs`:

| File | What it holds |
| --- | --- |
| `frametimes.tsv` | One line per frame from Wine's Vulkan present (patch 0009): process id, wall time in seconds, time since the last frame and time spent in the present call, in microseconds. Every run of the game while Connect is open adds to it |
| `session.tsv` | One line every 2 seconds during the last run of the game: CPU use of the game, wineserver and other Windows programs in % of one core, the game's thread count and busiest threads, GPU use, memory, thermal state (0 nominal to 3 critical), Low Power Mode, power source and the game's process id |
| `diagnostics.log` | What the recorder did |
| `trackmania-diagnostics-*.txt` | The reports, one for each run of the game. Each keeps the frames of the game processes its run names |

Connect starts the game through a short step that also runs as `Trackmania.exe` but draws nothing. A `Trackmania.exe` that closes without having drawn a frame doesn't end the run, so the step and the game it starts are one run. A game that has drawn frames ends the run as soon as it closes.

The report counts freezes over 50 ms that come in bursts, three or more within 2 seconds or one over 500 ms, as a loading screen or map change, together with 3 seconds around them. "Outside loading screens" is everything else. A 1% low is the frame rate of the frame at the 99th percentile of frame times. [tools/session.js](../tools/session.js) does the recording and the report.
