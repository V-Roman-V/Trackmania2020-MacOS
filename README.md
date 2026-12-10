# Trackmania 2020 for Apple Silicon Macs

Play Trackmania (2020) on a Mac with an M-series chip. This free, open-source project runs Ubisoft Connect and the game through Wine, with fixes for Apple's graphics and some speed-ups of its own. Sign-in, online races and [Openplanet](https://openplanet.dev) with its plugins all work.

> [!NOTE]
> For TrackMania Nations Forever and other Trackmania games, see [TrackMania-MacOS](https://github.com/vakesz/TrackMania-MacOS). This project was inspired by it and uses some of its Wine patches.

<table>
  <tr>
    <th width="50%">Ubisoft Connect</th>
    <th width="50%">Main menu</th>
  </tr>
  <tr>
    <td><img src="docs/images/ubisoft-connect.jpg" width="100%" alt="Ubisoft Connect's library with Trackmania installed"></td>
    <td><img src="docs/images/main-menu.jpg" width="100%" alt="Trackmania's main menu"></td>
  </tr>
  <tr>
    <th>In a race, with Openplanet</th>
    <th>On an online server</th>
  </tr>
  <tr>
    <td><img src="docs/images/in-game.jpg" width="100%" alt="A race on a campaign map, with Openplanet's menu bar and a frame rate counter"></td>
    <td><img src="docs/images/online-server.jpg" width="100%" alt="An online server, with Openplanet plugins"></td>
  </tr>
</table>

## What you need

- A Mac with Apple Silicon, M1 or newer. Intel Macs are not supported.
- macOS 14 Sonoma or newer.
- About 10 GB of free disk space.
- A Ubisoft account with Trackmania access, free Starter or Club.

## Install

Run in Terminal:

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/V-Roman-V/Trackmania2020-MacOS/main/install.sh)"
```

It takes a few minutes, and adds the Trackmania 2020 app to your Applications folder. See [what it installs](docs/install.md).

## Play

1. Open the **Trackmania 2020** app. Ubisoft Connect opens.
2. Read [About the sign-in](#about-the-sign-in), then sign in with your Ubisoft account.
3. Install Trackmania in Connect and press Play.

For fullscreen, disconnect any external display before you start the game. Your settings, maps and replays are in `Documents/Trackmania`, the same as on Windows.

### About the sign-in

Ubisoft's sign-in page turns Ubisoft Connect on Wine away. To get through, the browser inside Connect reports an **AMD Radeon RX 6800 XT** instead of your Mac's graphics. The game itself uses your Mac's real graphics.

Reporting hardware you don't have to pass a security check is your own decision, and at your own risk, including any risk to your Ubisoft account. It has worked with the accounts tried so far, but there is no guarantee. [More about the sign-in](docs/sign-in.md).

## Share how it runs

This has been tried on only a few Macs so far. If you play on another one, please share how it runs, even if everything works:

1. Quit Trackmania and Ubisoft Connect, then open **Trackmania 2020 Diagnostics** instead of the usual app.
2. Play for 5 to 10 minutes, then quit the game. A few seconds later a window says the report is ready.
3. Choose **Share on GitHub**. A [new "How it runs on my Mac" issue](https://github.com/V-Roman-V/Trackmania2020-MacOS/issues/new?template=how-it-runs.yml) opens in your browser, and Finder shows the report. Drag it into the issue.

The report is a text file you can read first. It holds your Mac's model, chip, memory, macOS version and displays, the game's graphics settings, how smoothly the game ran, and how many known errors were logged. It holds nothing personal: no name, account, serial number or file paths. Nothing is sent anywhere, and the report leaves your Mac only if you attach it yourself. [More about diagnostics](docs/diagnostics.md).

## Help

- [Troubleshooting](docs/troubleshooting.md): download errors, sign-in problems, fullscreen and more.
- [Openplanet](docs/openplanet.md): install it with one command.
- [Update or uninstall](docs/install.md#update): to update, run the install line again.
- Anything else: please [open an issue](https://github.com/V-Roman-V/Trackmania2020-MacOS/issues/new/choose).

## More

- [About this project](docs/about.md): what works, tested Macs, frame rates, what it solves, questions, and thanks to the projects it builds on.
- [Roadmap](docs/roadmap.md): what is being tested for the next release and planned improvements.
- For developers: [development notes](docs/development.md), [building](docs/building.md), [runtime and patches](docs/runtime.md) and [contributing](.github/CONTRIBUTING.md).

## License

This project's own scripts, tests and tools use the MIT license. Patches keep the license of the code they change. See [LICENSE](LICENSE).

Trademarks and game content belong to their owners. This is an unofficial community project, not affiliated with Nadeo or Ubisoft.
