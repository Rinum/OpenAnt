Open Ant is an open source game inspired by [Sim Ant][1]. It runs in the browser: nothing to install, alone or with others.

**[Play it now](https://rinum.github.io/OpenAnt/)**, on a computer, tablet or phone.

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-ffdd00?logo=buymeacoffee&logoColor=black)][14]

# The game

You are the yellow ant of the black colony. Your nest mates gather food, dig and raise the young by themselves. You set
how many of them do what, and lead them into battle. Kill the red queen before the red colony gets to yours.

* **Play alone** against the computer: easy, normal or hard. Kill the red queen on one patch of ground.
* **Full game**: land as a young queen, raise winged ants, send them on mating flights and spread over the yard and into
  the house. You win when no red colony is left and most of the house is yours.
* **Quick match**: join whoever is playing right now, up to 8 in a game. Friends can come along with the link or the code.
* **Play with friends**: send them a link, or tell them the code of the room. Black against red, or everybody against the computer.
* **Experiment**: put down food, ants, rocks, bugs or a rain storm and see what happens. Only when you play alone.

A game on your own is kept in the browser, so you can go on later.

You are not alone out there. A spider hunts ants, and takes a big band to bring down. A caterpillar becomes food for
everybody when enough ants surround it. Ant lions wait at the bottom of their pits. Sow bugs are only in the way. Rain
floods the deep parts of the nests and washes scents away, and feet, the lawn mower and bug spray come without much warning.

People can come and go during an online game. New players join the smaller team, the ant of a player who leaves becomes
a normal ant, and the computer runs a colony that has no players.

When a game is over, the next one starts in the same room. **Back to the last room** in the menu brings you back to the
friends you played with.

On a computer the game goes on while its tab or window is in the background, also for the player who runs it. Phones stop
pages that are not on the screen. Then another player runs the game, and you are back in it when you return.

# As an app

It needs no installation in a browser, but there is also an app for computers. It works without internet, and the game in it
updates itself.

| | |
|---|---|
| Zorin OS, Ubuntu, Linux Mint, Debian | [OpenAnt-linux.deb][10] |
| Other Linux | [OpenAnt-linux.AppImage][11] |
| Windows | [OpenAnt-windows.exe][12] |
| Mac | [OpenAnt-mac.zip][13] |

* **Linux:** open the `.deb` file and press Install. On Ubuntu 24.04 and what is made from it, like Zorin OS 18, take this one:
  a security rule there stops the AppImage. To use the AppImage elsewhere, allow it to run as a program first.
* **Windows** does not know who made it. Press *More info*, then *Run anyway*. The first start takes a while,
  because it unpacks itself into `%LOCALAPPDATA%\OpenAnt` (about 320 MB). After that it starts at once. To remove the game,
  delete that folder, too.
* **Mac:** unpack it and open the app. The first time, macOS refuses: go to *System Settings*, *Privacy & Security*, and
  press *Open Anyway*.

The app looks for a new version of the game when it starts and every few hours. It never interrupts a game: the menu says when
one is ready. There you can also check yourself, or switch that off. Friends in the app and in browsers play together. To join
a friend from the app, type the code of the room (or paste the link) under **Play with friends**.

# Try it on your computer

You need [Node.js][3], only to serve the files:

    cd Server
    node run.js

Then open <http://127.0.0.1:8088/>.

# Put it on the web

The `gh-pages` branch is what <https://rinum.github.io/OpenAnt/> shows. To put the game somewhere else, copy these from the
`Server` folder to any web space: `index.html`, `favicon.ico`, `css`,
`images`, `js`, `music` and `sounds`. There is no server program and no database.

The desktop apps get new versions of the game from there. They look at `version.json`, so make that anew every time, after
committing the changes: `node Desktop/version.js <folder that is published>`.

Online games need none either. The browser of one player runs the game and the others connect straight to it (WebRTC).
If that player leaves, another one carries on. The free public [PeerJS][4] service introduces the browsers to each
other. To use your own [PeerServer][5] instead, set this in `index.html` before `openant.js` is loaded:

    <script>OPENANT_PEER = {host: 'peer.example.com', port: 443, path: '/', secure: true};</script>

Good to know:

* Players connect to each other directly, so they could find out each other's IP address. The menu says so.
* Some company and school networks do not allow such connections.
* The player who runs the game could cheat. It is a game among friends, not a tournament.

# The code

* `Server/js/Game/Sim.js`: the rules. No graphics and no network, so it also runs in Node.js.
* `Server/js/Game/Nature.js`: more rules: spider, bugs, rain, feet, lawn mower and bug spray.
* `Server/js/Game/Nest.js`: more rules: digging, the rooms of a nest, and who carries what where.
* `Server/js/Game/Yard.js`: the full game: all the patches of the yard and the house.
* `Server/js/Game/View.js`: draws the world and moves the camera.
* `Server/js/Game/Ants.js`: how ants look and walk. It takes the bodies from the team's pictures and adds moving legs and antennae.
* `Server/js/Game/Spider.js`: how the spider looks and walks. Its head is the face on the team's button.
* `Server/js/Game/Mower.js`: how the lawn mower looks.
* `Server/js/Game/Soil.js`: how the dirt and the tunnels in it look.
* `Server/js/Game/Ground.js`: how the yard looks: the ground, plants, twigs, pebbles and boulders.
* `Server/js/Game/Food.js`, `Server/js/Game/Critters.js`: paint the food, the bugs and everything else that has no picture.
* `Server/js/Game/Sound.js`: what the ants hear. `Server/sounds` has the
  recordings, all free of rights, and where they come from.
* `Server/js/Game/Net.js`: rooms, quick match, and moving a game to another player.
* `Server/js/Game/Ahead.js`: online, lets your own ant set off at once instead of after the answer of the host.
* `Server/js/openant.js`: puts it together, mouse, keys and the panel.
* `Server/js/app.js`: starts the game, and what is different in the desktop app.
* `Server/js/windows.js`: the graphs and the map of the yard.
* `Server/js/loading.js`: runs first, fetches the pictures and shows how far it is.
* `Server/js/Prime`: the small framework underneath.

Tests of the rules, and computer against computer:

    node test/sim.js
    node test/balance.js

The folder `Desktop` has the app around the game, made with [Electron][9]:

* `Desktop/main.js`: the window. The game runs in it as in a browser, without access to the computer.
* `Desktop/preload.js`: the few things that the game may ask of the app.
* `Desktop/updates.js`: fetches new versions of the game, and goes back when one does not start.
* `Desktop/build/portable.nsi`: the start of the Windows program, which unpacks the app the first time.

To try the app, to test the updates, and to build it for the system you are on (the result is in `Desktop/dist`):

    cd Desktop
    npm install
    npm start
    npm test
    npm run dist

GitHub builds all of them when a release is published, see `.github/workflows/apps.yml`. Name the release like `v1.2.3`.
When something in `Desktop` changes that people need, make `shell` in `Desktop/package.json` one higher: the apps then say
that there is a new one to download.

# Support and documentation

You can look for information at:

* r/OpenAnt on reddit
    * <http://www.reddit.com/r/openant>

* Project home
    * <https://github.com/Rinum/OpenAnt>

* Github wiki
    * <https://github.com/Rinum/OpenAnt/wiki/_pages>

* Issue list at Github (report bugs here)
    * <https://github.com/Rinum/OpenAnt/issues>

# Credits

OpenAnt is inspired by [SimAnt][1], the 1991 game by Maxis, designed by Will Wright. It is a fan project and has no
connection to Maxis or its owners.

## In this game

* Some of the game and UI art: Reddit [u/jibijib][15]

## The prototype

OpenAnt started in 2011 as an [early prototype][7], little more than an ant that could walk around, and was never finished.
Thanks to the people who helped with it:

* Art: Reddit [u/jibijib][15]
* Code: Reddit [u/sequenceGeek][16], Reddit [u/Xoipos][17] and [everyone else who contributed][18]

Did I miss crediting you here? [Reach out to me][8] and I will add you.

# Support the game

OpenAnt is free, all of it, and stays that way. If you enjoy it, you can [buy me a coffee][14].

# License

[GNU General Public License v3][6]. `peerjs.min.js` is under the MIT license.

[1]: http://en.wikipedia.org/wiki/SimAnt
[3]: https://nodejs.org/
[4]: https://peerjs.com/
[5]: https://github.com/peers/peerjs-server
[6]: http://www.gnu.org/copyleft/gpl.html
[7]: https://github.com/Rinum/OpenAnt/tree/08d1686/Deprecated
[8]: https://github.com/Rinum/OpenAnt/issues
[9]: https://www.electronjs.org/
[10]: https://github.com/Rinum/OpenAnt/releases/latest/download/OpenAnt-linux.deb
[11]: https://github.com/Rinum/OpenAnt/releases/latest/download/OpenAnt-linux.AppImage
[12]: https://github.com/Rinum/OpenAnt/releases/latest/download/OpenAnt-windows.exe
[13]: https://github.com/Rinum/OpenAnt/releases/latest/download/OpenAnt-mac.zip
[14]: https://buymeacoffee.com/rinum
[15]: https://www.reddit.com/user/jibijib
[16]: https://www.reddit.com/user/sequenceGeek
[17]: https://www.reddit.com/user/Xoipos
[18]: https://github.com/Rinum/OpenAnt/graphs/contributors
