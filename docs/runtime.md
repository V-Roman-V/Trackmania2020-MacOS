# Runtime

The runtime is Wine 11.17 built for x86_64. It runs under Rosetta 2 with new WoW64, and draws through MoltenVK 1.4.2. Wine gets five general macOS patches from [TrackMania-MacOS](https://github.com/vakesz/TrackMania-MacOS) and thirteen additional patches (including its named Dock app-bundle patch). DXVK is built for 32-bit and 64-bit programs. [Building](building.md) explains how the pieces are put together.

## Patches

| Patch | Purpose | How it was checked |
| --- | --- | --- |
| Wine base 0002 | Give winmm's multimedia timers their own lock, so they don't wait on other winmm calls | TrackMania-MacOS's tests, and every play session here |
| Wine base 0005 | Answer `SleepEx(0, TRUE)` without asking wineserver when no APC is waiting | Same |
| Wine base 0009 | Report no audio capture devices, so macOS never asks for the microphone | Same |
| Wine base 0010 | Report why WinHTTP rejected a certificate, without weakening the check | Same |
| Wine base 0011 | Keep the certificate errors that a request didn't ask to ignore | Same |
| Wine 0001 | Enter 64-bit code with a far call under Rosetta, because a far jump can leave the translator in 32-bit mode | Connect's renderer processes stop crashing |
| Wine 0002 | Forward drawing on another process's window to the process that owns it, so Connect's software-composited window appears | Connect's main window draws |
| Wine 0003 | Keep WebGL on D3D11 in Connect's GPU process, since Connect ignores Chromium switches | Sign-in passes; a test program read the WebGL renderer string through Connect's own ANGLE libraries |
| D9VK 0001 | Copy the whole adapter name, which was cut in half | Same test program; sign-in passes |
| D9VK 0002 | Avoid two shader forms that Metal rejects: `SV_Coverage` passed to a function, and a mip query on a multisampled texture | `tests/probes/msprobe.c` before and after; 33 failed pipelines in play before, 0 after |
| D9VK 0003 | Replace two geometry shaders with vertex shaders that pick the render target layer | Reading back every layer with the game's own shaders before and after; shadows correct in play |
| Wine 0004 | Queue Vulkan calls that return nothing and send them across together | `tests/probes/drawbench.c` before and after; `tests/probes/drawcheck.c` gives the same picture and compute result, and dropping any queued call changes them |
| D9VK 0004 | Fetch descriptor sets several at a time | Same two probes |
| Wine 0005 | Read the performance counter with `rdtsc` under Rosetta, without crossing to the Unix side | `tests/probes/qpccheck.c`, which fails if the counter starts wrong, stops catching up, or runs at the wrong rate |
| Wine 0006 | Answer a look at the message queue with no timeout from shared memory, without asking wineserver | `tests/probes/msgcheck.c` gives the same 19 answers as before, and changes if the shortcut is broken in any of four ways |
| Wine 0007 | Signal the manual-reset process `idle_event` only once instead of calling `NtSetEvent` on every message wait | `tests/probes/idlecheck.c` (GUI subsystem): `WaitForInputIdle` still succeeds and one poll drops from 8.6 µs to 536 ns |
| Wine 0008 | Skip a `SetPriorityClass` that changes nothing, and make Mach kernel calls for a thread only when its priority changed, avoiding ~540 Mach RPCs per no-op `SetPriorityClass`. A base priority update still walks every thread, because Wine uses it to apply the priorities of threads that started before the process's task port arrived, such as the main thread | `tests/probes/priocheck.c` (64 threads): priority changes still match and no-op `SetPriorityClass` drops from 185.6 µs to 7.6 µs; in play `wineserver` CPU dropped from 18.5% to 7% |
| Wine 0009 | Buffer per-frame Vulkan present times (`dt_us`, `present_us`) to `TM2020_FRAMETIME_LOG` when set, for `bin/tm2020 diag` and `report` | `bin/tm2020 diag` writes `frametimes.tsv` with negligible overhead (~0.2 µs/frame on the present thread) and zero overhead when unset |
| Wine 0010 | Complete non-overlapped `ws2_32` non-blocking `recv()` / `recvfrom()` without allocating a server async or making a second `set_async_direct_result` round-trip. Only on sockets nothing watches for input: with `WSAEventSelect`, `WSAAsyncSelect` or a pending `select()` on the socket, the shortcut would report the data being read as a new `FD_READ`, so those sockets keep Wine's usual path | `tests/probes/sockcheck.c`: all 14 UDP/TCP/overlapped/`WSAEventSelect` checks pass, and non-blocking empty `recvfrom()` drops from 17.8 µs to 7.2 µs. The check for no `FD_READ` after draining fails if every socket takes the shortcut |
| Wine 0011 | When `TM2020_SLOWCALL_LOG` is set, log each call that kept a thread waiting: a wineserver request over 1 ms (`TM2020_SLOWCALL_US`), a wait of the main thread over 40 ms (`TM2020_SLOWWAIT_US`) on an object, a lock or a sleep, and a call in winemac.drv that waited over 1 ms for the Mac's main thread, with the function that called. The report matches them to freezes | `tests/probes/slowcheck.c`: all checks pass in both runs. A wineserver round trip costs 0.1 to 0.4 µs more while the log is on, about 8 µs either way, and nothing more while it is off |
| Wine 0012 | Start Wine processes through named `.app` bundle symlinks in `WINE_APP_BUNDLES` so macOS shows "Trackmania 2020" and "Ubisoft Connect" in the Dock instead of "wine" (adapted from [TrackMania-MacOS](https://github.com/vakesz/TrackMania-MacOS), MIT) | `tests/test-cli.sh` checks the generated `.tm2020-dock` bundles and symlinks; verified in-game in the macOS Dock |
| Wine 0013 | Read cursor position via thread-safe `CGEventCreate(NULL)` + `CGEventGetLocation()` in `macdrv_get_cursor_position()` instead of blocking on the Cocoa main thread (`OnMainThread`) | `tests/probes/cursorcheck.c`: `GetCursorPos` drops from 10.9 µs (with >1 ms `macos` slowcalls; up to 331 ms under memory pressure on an 8 GB M2) to 0.6 µs with 0 `macos` slowcalls |
| D9VK 0005 | Always pass a display mode change on to Wine, even when the mode looks current. While the game isn't the active app, Wine on macOS keeps a mode change for later and reports the old mode until then, so leaving fullscreen in that state skipped restoring the desktop mode, and the screen switched to 1800×1169 later behind a window the size of the desktop | Found in the code after a session whose log showed the game going fullscreen, back to the desktop size, then to a desktop-sized window, with the screen left at 1800×1169. Not reproduced on purpose yet |

Sign-in started to pass after D9VK 0001 and a fresh browser profile for Connect were tried together, so it isn't known which of the two mattered. If sign-in breaks after a Connect update, look at both first.

The 32-bit DXVK only has D9VK 0001. Only Connect uses it, and that is the build that passed sign-in. The 64-bit DXVK has all five.

TrackMania-MacOS has more patches, for Direct3D 9 shaders, d3dx9, its x87 helper and the Direct3D 9 parts of D9VK. Trackmania 2020 and Connect use none of those, so they are left out, and so are the parts of its build that only TrackMania Nations Forever needs.

The stand-in shaders are stored as bytecode in `patches/d9vk/0003`. Their HLSL source is in `tools/standin-shaders.c`.

## Why Connect and the game use different graphics paths

Connect's interface is Chromium, and its GPU process can't reach `upc.exe`'s window through OpenGL, because winemac has no cross-process GL. So `bin/tm2020` turns hardware acceleration off in Connect's settings and the interface composites in software through GDI, which Wine 0002 forwards to the window. This costs two copies per frame, which is fine for a launcher and wrong for a game.

WebGL draws offscreen, so it doesn't need the window. It runs on DXVK in Connect's GPU process, because Ubisoft's sign-in reads the WebGL renderer. See [Sign-in and the reported GPU](development.md#sign-in-and-the-reported-gpu).

The game is a normal 64-bit D3D11 program. It gets DXVK from `bin/tm2020`, which sets DLL overrides for `UplayWebCore.exe` and `Trackmania.exe` only. Everything else in the prefix keeps Wine's own D3D, which stops at feature level 9_3 on this GPU.

## What a switch into Wine costs

DXVK is Windows code and MoltenVK is Unix code, so every Vulkan call between them crosses from one side to the other. On macOS each direction has to change GSBASE, because Windows code finds its thread data through `%gs` and macOS does too, in a different place. That takes a system call, `_thread_set_tsd_base`, and 175 ns under Rosetta. A whole crossing takes about 390 ns, so this one step is about 90% of it. `wrgsbase` would be the fast way, and it faults under Rosetta.

A draw took four such calls: `vkAllocateDescriptorSets`, `vkUpdateDescriptorSetWithTemplate`, `vkCmdBindDescriptorSets` and `vkCmdDraw`. That was about 1.4 µs of the 2 µs that DXVK's render thread spent on it. Wine 0004 takes care of the three that return nothing, and D9VK 0004 of the one that does.

Calls that go through wineserver cost more. In `tests/probes/callbench.c`, setting or waiting on an event takes 7 to 9 µs, and waking another thread with an event takes 22 µs. Locks stay in the process and take 4 to 13 ns.

`TM2020_TRACE=trackmania.exe:+syscall bin/tm2020 diag` records which calls the game makes, for the game alone. Each call adds about 130 bytes to `connect.log` and about 3.7 µs, so keep that run short and don't read its frame rate as normal. Two minutes of driving made 2.9 GB. In a race the game made about 2,370 calls per frame, and about 1,830 of them were on its busiest thread:

| Call | Per frame, busiest thread | Each | Per frame |
| --- | --- | --- | --- |
| `QueryPerformanceCounter` | 1,590 | 406 ns | 0.65 ms |
| `MsgWaitForMultipleObjectsEx` with no wait | 27 | 8.8 µs | 0.24 ms |
| `ReadProcessMemory` on itself, mostly 1 byte | 121 | 815 ns | 0.10 ms |

These counts come from one traced run on one map. The clock count follows frames and not time: it stays near 1,000 per frame in menus at 95 and at 127 FPS. Wine 0005 removes the first row, and Wine 0006 the second. In a minute of driving on the same map without the trace, the busiest thread then did 5.0 ms of work per frame instead of 5.4 ms, which is less than the table adds up to. At about 122 FPS it still isn't running for about 3 ms of each frame. The third stays, because moving it to the Windows side would turn a failed read into an exception that the game would see.

## Connect during play

Connect uses more than a core with its window open, even with nothing happening, because each frame goes through software compositing and two copies. Minimizing the window takes that from about 120% of a core to 1%. `tools/connect-idle.c` does this when `Trackmania.exe` starts and restores the window when it exits, without activating anything, so it can't take focus from the game. It ends by itself two minutes after Connect is gone. In a 36-minute session Connect's median CPU use was 0%.

macOS doesn't turn Game Mode on for this setup. RunningBoard sees each Wine process as `anon<wine>`, with no app identity, and Connect starts the game, so an app bundle around Wine doesn't change that. `xcrun gamepolicyctl game-mode set on` forces it on for the whole system, and `set auto` goes back. That has not been measured.

## Settings

`config/dxvk.conf` has one section for each program. `UplayWebCore.exe` reports an AMD Radeon RX 6800 XT and has the state cache off, since Connect's folder isn't ours to write in. `Trackmania.exe` sees the real GPU and has `dxvk.enableAsync` on, so pipelines compile in the background and do not stall the render thread. A draw that needs an unfinished pipeline is skipped, so geometry can be missing for a moment on a first visit.

`bin/tm2020` keeps the state cache in `~/Games/TM2020/dxvk-cache`. It lists every pipeline the game has used, which helps when working out whether a shader is really used in play.

## Known limits

**Fullscreen and a second display.** With a second display connected, the game never calls `SetFullscreenState`, stays windowed, and picking a resolution in its settings does nothing. With only the laptop panel, it switched to real fullscreen about 15 seconds after starting. Both were seen once, and the two runs also had different saved display settings, so this still needs a clean comparison. Why a second display stops the game from asking is not known. The mode lists look fine in both cases, and DXVK reports no errors.

**A fullscreen hang in Wine.** `tests/probes/fsprobe.c` calls `SetFullscreenState` directly, and the call doesn't return, with or without a second display, although the display mode changes. The suspect is `apply_display_settings` in win32u, which waits for explorer.exe's restorer window with no timeout, but that is not confirmed. The game goes through the same call without hanging, so something about the probe's setup matters.

**winemac and other displays.** `macdrv_ChangeDisplaySettings` only handles the main display, so a game can't change the mode of an external one.

**Geometry shaders.** Metal has no geometry stage, and MoltenVK drops it without an error, wiring the vertex shader to the pixel shader. The game's shader cache has five geometry shaders. D9VK 0003 covers the two seen in play. `EnergyGeom`, `ParticleVoxelization` and `PixelBlendCubes` stay broken, and have not been seen in play so far.

**Tessellation.** The hull and domain shaders tried so far compile, but none has been seen in play, so how they look is unknown.

**A silent run is not a pass.** MoltenVK can drop what it does not support without an error. When testing a shader stage, run with `MVK_CONFIG_DEBUG=1` to see which stages were converted, and read the result back.
