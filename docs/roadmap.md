# Roadmap & Planned Improvements

This document tracks what is currently being tested for the next release and what is planned next. Goals are prioritized around four areas:

1. **Smooth frame pacing** (eliminating main-thread stalls and micro-freezes)
2. **Low input lag** (critical for competitive racing)
3. **Higher FPS** on Apple Silicon GPUs
4. **Stability across different Macs** (8 GB and 16 GB+ machines, single and multi-display setups, Ubisoft Connect and Steam installs)

---

## In Progress (Testing for Next Release)

- **Remove Cocoa main-thread stalls when reading cursor position (Wine 0013):** Read cursor coordinates via thread-safe CoreGraphics (`CGEventCreate` + `CGEventGetLocation`) instead of blocking on Cocoa's main thread, fixing freezes up to 331 ms seen on 8 GB Macs under memory pressure.
- **Lower input lag (`dxgi.maxFrameLatency`):** Cap DXVK's pre-rendered frame queue (testing `1` vs `2` vs default `3`) to cut queued-frame steering latency.
- **Higher GPU throughput (`MVK_CONFIG_FAST_MATH_ENABLED`):** Test enabling Metal fast math (`MVK_CONFIG_FAST_MATH_ALWAYS`) for Trackmania's shaders, verifying FPS gain and visual accuracy.
- **Keep Ubisoft Connect idle during play (`connect-idle.c`):** Minimize all visible Connect windows and re-check periodically so Connect cannot pop back up and burn CPU behind the game.
- **8 GB Mac memory tuning:** Automatically tune DXVK memory reporting and shader compiler threads on 8 GB Macs to reduce wired GPU memory and SSD swap pressure (under real-game verification).
- **Steam & custom install folder detection:** Automatically detect Trackmania installed via Steam inside the Wine prefix and support a `TM2020_GAME_DIR` override so Openplanet and diagnostics work without manual registry edits.
- **Installer hardening:** Cleanly replace leftover broken runtime folders from interrupted installs.

---

## Planned / Under Investigation

- **Fullscreen with a second display:** Investigate why Trackmania skips `SetFullscreenState` when an external display is connected, and look into `winemac.drv` display mode switching on non-primary monitors.
- **Controller and joystick support:** Test Wine's built-in macOS IOKit HID path across USB and Bluetooth controllers (Xbox, PlayStation DualSense/DS4, Nintendo Switch Pro). If non-Xbox controllers have mapping or XInput issues, bundle SDL2 (`--with-sdl`) into the runtime for full plug-and-play controller support and rumble.
- **macOS Game Mode:** Verify whether exclusive fullscreen activates macOS Game Mode automatically and measure its effect on frametimes and Bluetooth controller latency.
- **8 GB Mac loading & swap optimization:** Continue tuning based on community diagnostics reports from 8 GB M1/M2/M3 Macs.
- **Remaining geometry shaders:** Add stand-in vertex shaders for the remaining rarely used geometry shaders (`EnergyGeom`, `ParticleVoxelization`, `PixelBlendCubes`) if any map in play triggers them.

---

## How You Can Help

If you run Trackmania 2020 on another Mac model, macOS version, display setup, or controller, please share a [diagnostics report](diagnostics.md) in a [GitHub issue](https://github.com/V-Roman-V/Trackmania2020-MacOS/issues/new?template=how-it-runs.yml). Real reports from different hardware directly guide what gets fixed next.
