# About this project

## What works

| Part | Status |
| --- | --- |
| Ubisoft Connect | Opens, signs in, downloads and updates the game |
| The game | Draws correctly on Apple's Metal |
| Frame rate | Median 145 FPS in fullscreen at 1800×1169, see [Frame rate](#frame-rate) |
| Online races | Work, with free Starter access and with Club access |
| Openplanet | Works, with plugins from its Plugin Manager. One command installs it, see [Openplanet](openplanet.md) |
| Fullscreen | Works on the Mac's own display. While an external display is connected, the game stays in a window |

## Tested Macs

| Mac | What was seen | From |
| --- | --- | --- |
| MacBook Pro, M5 Pro, macOS 27 | See [Frame rate](#frame-rate) | The author |
| Mac mini, M2 (2023) | Easy setup, about 80 FPS on average, maps take about 10 seconds to load, an occasional pause of a tenth of a second | [Issue #1](https://github.com/V-Roman-V/Trackmania2020-MacOS/issues/1) |

It should work on any Apple Silicon Mac, with a lower frame rate on smaller chips. If you try it on another Mac, please [share a diagnostics report](diagnostics.md), even if everything works.

## What this project solves

A standard Wine setup doesn't get far with Trackmania on a Mac. These are the problems this project had to solve:

- **Signing in.** Ubisoft's sign-in page answers "Access is temporarily restricted" to Connect on Wine. Here it lets you in. Please read [About the sign-in](sign-in.md) to see how.
- **Ubisoft Connect itself.** Its window stayed blank, and its web pages crashed under Rosetta. Two Wine patches and one of its settings fix both.
- **Correct graphics.** Metal rejected 33 of the game's graphics pipelines, so levels had no ground. Metal also has no geometry shaders, which two of the game's lighting passes need. Patches to DXVK fix both, and every pixel, vertex and compute shader in the game's shader cache, 4,847 of them, now compiles on Metal.
- **Openplanet.** Openplanet loads under Wine and Rosetta, with plugins from its Plugin Manager. `tm2020 openplanet` installs it into the game's folder, which it finds by itself.
- **Speed.** Connect kept redrawing its window behind the game, which cost more than a whole CPU core, and now it rests while you play. DXVK's calls into Wine now go across in batches. On the same map, that raised the median from 119 to 124 FPS, and the frame rate held 90% of the time from 107 to 114 FPS. Two smaller changes take another 0.4 ms of work per frame off the game's busiest thread, and two more cut Wine's own server from 18.5% to 7% of a core during play.
- **No paid software.** You don't need CrossOver or any other paid tool. Everything is built from public source code, and you can build it yourself.

## Frame rate

| Display | Settings | Frame rate |
| --- | --- | --- |
| Fullscreen, 1800×1169 | Shadows High, 4x MSAA, capped at 150 | Median 145 FPS over 11 minutes on two maps, and 111 FPS or more 90% of the time. The two maps' medians were 146 and 143, and four shorter runs had medians between 131 and 148 |

Measured on a MacBook Pro with M5 Pro, with version 1.1 and [Trackmania 2020 Diagnostics](diagnostics.md), which counts every frame outside loading screens. The [development notes](development.md#metrics) have more measurements and how they were taken.

## Questions

**Is it free?** This project is free and open source. Trackmania's Starter access is free too, and Club is a paid subscription from Ubisoft. Your Ubisoft account decides which one you have, and both work the same way here.

**Is this official?** No. It is an independent community project, not affiliated with Nadeo or Ubisoft. Ubisoft Connect and the game download from Ubisoft, and you sign in with your own account. Nothing of theirs is in this repository.

**Can I build it myself?** Yes. The [development notes](development.md) explain how to build the runtime from source, and everything else about how this works.

## Thanks

This project stands on other people's hard work. With gratitude to:

- [TrackMania-MacOS](https://github.com/vakesz/TrackMania-MacOS) for the way to build Wine on Apple Silicon that this build follows, and for five of the Wine patches.
- [Wine](https://www.winehq.org) for the Windows compatibility layer everything here is built on.
- [DXVK](https://github.com/doitsujin/dxvk) and the [d9vk fork](https://github.com/Sikarugir-App/d9vk) for turning Direct3D into Vulkan.
- [MoltenVK](https://github.com/KhronosGroup/MoltenVK) for running Vulkan on Apple's Metal.
- Apple's Rosetta 2 for translating the x86 code on Apple Silicon.
- [MetalSharp](https://github.com/metalsharp/MetalSharp) for working out the sign-in workaround.
- Porting Kit, whose Wine build showed the mode switch that works under Rosetta.
- [Openplanet](https://openplanet.dev) for its plugin platform.
- Nadeo and Ubisoft for Trackmania itself.
