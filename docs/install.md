# Install, update and uninstall

## Install

Run in Terminal:

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/V-Roman-V/Trackmania2020-MacOS/main/install.sh)"
```

The script installs Rosetta 2 if it is missing, the runtime from this project's GitHub release (about 110 MB) and Ubisoft Connect (about 250 MB), and adds two apps: Trackmania 2020, and Trackmania 2020 Diagnostics for [sharing how the game runs](diagnostics.md). It takes a few minutes.

The runtime comes from this project's [GitHub release](https://github.com/V-Roman-V/Trackmania2020-MacOS/releases), and the installer checks its SHA-256 checksum before using it. Ubisoft Connect comes straight from Ubisoft. Rosetta 2 is Apple's translator for programs made for Intel Macs, which Wine needs.

## What the installer puts on your Mac

| What | Where |
| --- | --- |
| The Trackmania 2020 and Trackmania 2020 Diagnostics apps | `/Applications`, or `~/Applications` if you can't write to `/Applications` |
| Ubisoft Connect and the game, in their own Windows folder (a Wine prefix) | `~/Games/TM2020` |
| Logs and diagnostics reports | `~/Games/TM2020/logs` |
| The runtime (Wine, DXVK, MoltenVK) and the launcher scripts | `~/Library/Application Support/Trackmania2020` |
| Ubisoft Connect's installer | `~/Library/Caches/Trackmania2020` |
| Game settings, maps and replays, the same as on Windows | `~/Documents/Trackmania` |

## Update

Run the same install line again. The game, your sign-in and your settings stay. Ubisoft Connect and the game keep themselves up to date, as on Windows.

## Uninstall

Run this and confirm with `yes`:

```sh
"$HOME/Library/Application Support/Trackmania2020/launcher/bin/tm2020" uninstall
```

This removes Ubisoft Connect, the game, the runtime and both apps. Your settings, maps and replays in `Documents/Trackmania` stay.
