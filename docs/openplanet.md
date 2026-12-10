# Openplanet

[Openplanet](https://openplanet.dev) adds plugins and tools to the game, and it is installed and kept up to date automatically by default. Version 1.29.14 was tested.

- **First install:** Once you have installed Trackmania in Ubisoft Connect, the next time you open **Trackmania 2020** (after quitting Connect) it downloads the latest Openplanet release from [openplanet.dev](https://openplanet.dev/download) and installs it into the game's folder automatically.
- **Opening Openplanet:** Press F3 (`fn F3` on most Mac keyboards) in the game. With Starter access, Openplanet only loads signed plugins.
- **Updates:** Starting the game automatically checks for Openplanet updates and reinstalls it after Trackmania updates (skipping silently when offline).
- **Manual install:** You can also install or reinstall it manually at any time while Connect is closed:

  ```sh
  "$HOME/Library/Application Support/Trackmania2020/launcher/bin/tm2020" openplanet
  ```

  Or pass a downloaded installer file (`openplanet ~/Downloads/OpenplanetNext_*.exe`).
- **Steam or custom install folder:** The launcher checks Ubisoft Connect's install folder and Steam's default folder (`drive_c/Program Files (x86)/Steam/steamapps/common/Trackmania`) automatically. If Trackmania is installed elsewhere, set `TM2020_GAME_DIR` to its folder (Mac or Windows path).
- **Opting out:** To disable automatic Openplanet installation and updates, create an empty file `~/Games/TM2020/openplanet.disabled` (or launch with `TM2020_NO_OPENPLANET=1`).
