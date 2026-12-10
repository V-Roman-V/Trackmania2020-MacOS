# Roadmap & Planned Improvements

This document tracks recent improvements and what is planned next. Goals are prioritized around four areas:

1. **Smooth frame pacing** (eliminating main-thread stalls and micro-freezes)
2. **Low input lag** (critical for competitive racing)
3. **Higher FPS** on Apple Silicon GPUs
4. **Stability across different Macs** (8 GB and 16 GB+ machines, single and multi-display setups, Ubisoft Connect and Steam installs)

---

## Recently Shipped (v1.3.0)

- **Removed Cocoa main-thread stalls when reading cursor position (Wine 0013):** Reads cursor coordinates via thread-safe CoreGraphics (`CGEventCreate` + `CGEventGetLocation`) instead of blocking on Cocoa's main thread, fixing freezes up to 331 ms seen on 8 GB Macs under memory pressure.
- **Higher GPU throughput (`MVK_CONFIG_FAST_MATH_ENABLED=1`):** Enabled Metal fast math (`MVK_CONFIG_FAST_MATH_ALWAYS`) by default (+8% median FPS in testing with no visual regressions).
- **Lower input lag (`dxgi.maxFrameLatency = 1`):** Capped DXVK's pre-rendered frame queue to 1 frame with no FPS penalty.
- **Keep Ubisoft Connect idle during play (`connect-idle.c`):** Minimizes all visible Connect windows and re-checks every 2 seconds so Connect stays near 0-1% CPU behind the game.
- **8 GB Mac memory tuning:** Automatically caps DXVK's reported device memory (`2048` MB) and shader compiler threads (`2`) on 8 GB Macs to reduce wired GPU memory and SSD swap pressure.
- **Steam & custom install folder detection:** Automatically detects Trackmania installed via Steam inside the Wine prefix and supports a `TM2020_GAME_DIR` override for Openplanet and diagnostics.
- **Installer hardening:** Cleanly replaces leftover broken runtime folders from interrupted installs.

---

## Planned / Under Investigation

- **Fullscreen with a second display:** Investigate why Trackmania skips `SetFullscreenState` when an external display is connected, and look into `winemac.drv` display mode switching on non-primary monitors.
- **Controller and joystick support:** Test Wine's built-in macOS IOKit HID path across USB and Bluetooth controllers (Xbox, PlayStation DualSense/DS4, Nintendo Switch Pro). If non-Xbox controllers have mapping or XInput issues, bundle SDL2 (`--with-sdl`) into the runtime for full plug-and-play controller support and rumble.
- **macOS Game Mode:** Investigate why macOS Game Mode does not activate automatically for Wine fullscreen windows and measure its effect on frametimes and Bluetooth controller latency.
- **8 GB Mac loading & swap optimization:** Continue tuning based on community diagnostics reports from 8 GB M1/M2/M3 Macs.
- **Remaining geometry shaders:** Add stand-in vertex shaders for the remaining rarely used geometry shaders (`EnergyGeom`, `ParticleVoxelization`, `PixelBlendCubes`) if any map in play triggers them.

---

## How You Can Help

If you run Trackmania 2020 on another Mac model, macOS version, display setup, or controller, please share a [diagnostics report](diagnostics.md) in a [GitHub issue](https://github.com/V-Roman-V/Trackmania2020-MacOS/issues/new?template=how-it-runs.yml). Real reports from different hardware directly guide what gets fixed next.
