# Troubleshooting

**Connect says "Unable to start download (Code: 17004)".** This is usually the network. Some school and office networks block Ubisoft's download server. This command checks yours:

```sh
"$HOME/Library/Application Support/Trackmania2020/launcher/bin/tm2020" check-download
```

If it says `BLOCKED`, download the game on another network. Game updates come from the same server, so they need such a network too.

**"Access is temporarily restricted" at sign-in.** See [About the sign-in](sign-in.md).

**The game stays in a window.** Disconnect external displays before you start the game, then choose Fullscreen in the game's display settings.

**Parts of a map are missing for a moment.** The first time you visit a map, the game's shaders are prepared in the background, and some parts can be missing for a second. That goes away by itself.

**The app says "Trackmania 2020 could not start".** The message says why. Running the install line again fixes most problems.

**Diagnostics says "Quit Trackmania and Ubisoft Connect first".** A recording has to start Connect itself. Quit the game and Connect, then open Trackmania 2020 Diagnostics again.

**Slow map loads or short pauses on an 8 GB Mac.** Unified memory is shared between macOS, Ubisoft Connect, Trackmania and the GPU. Close browser tabs and background apps before playing, and lower **Textures** (Medium or Low) and **Antialiasing** (2x or Off) in Trackmania's display settings to reduce wired GPU memory and SSD swap. On 8 GB Macs, the launcher also caps DXVK's reported video memory and shader compiler threads automatically.

**Stutter or a low frame rate.** Please [share a diagnostics report](diagnostics.md). It shows what slowed the game down far better than a description can.

**Something else.** Please [open an issue](https://github.com/V-Roman-V/Trackmania2020-MacOS/issues/new/choose). The logs are in `~/Games/TM2020/logs`. Connect's log, `connect.log`, can contain account details and download links, so look through it before you share it.
