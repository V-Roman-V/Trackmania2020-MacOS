# About the sign-in

Please read this before you sign in.

Ubisoft protects its sign-in page with a service called DataDome, which turns Connect on Wine away with "Access is temporarily restricted". It looks at which graphics card the page's WebGL reports.

To get through, the browser inside Ubisoft Connect reports an **AMD Radeon RX 6800 XT** instead of your Mac's graphics. The [MetalSharp](https://github.com/metalsharp/MetalSharp) project worked out this approach. Only Connect's browser sees that card, and the game uses your Mac's real graphics.

Reporting hardware you don't have to pass a security check is your own decision, and at your own risk, including any risk to your Ubisoft account. It has worked with the accounts tried so far, with both Starter and Club access, but there is no guarantee.

## "Access is temporarily restricted" all the same

If you saw this page before, Connect's browser data may be flagged. Quit Connect, run this, and open the app again. Your games are not affected.

```sh
cd ~/Games/TM2020/prefix/drive_c/users/"$(id -un)"/AppData/Local/"Ubisoft Game Launcher"/cache && mv http2 http2.old
```

The [development notes](development.md#sign-in-and-the-reported-gpu) explain how the reported card is set up.
