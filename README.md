Open Ant is an open source game inspired by [Sim Ant][1]. It runs in the browser: nothing to install, alone or with others.

**[Play it now](https://rinum.github.io/OpenAnt/)**, on a computer, tablet or phone.

# The game

You are the yellow ant of the black colony. Your nest mates gather food, dig and raise the young by themselves. You set
how many of them do what, and lead them into battle. Kill the red queen before the red colony gets to yours.

* **Play alone** against the computer: easy, normal or hard.
* **Quick match**: join whoever is playing right now, up to 8 in a game.
* **Play with friends**: send them a link. Black against red, or everybody against the computer.
* **Experiment**: put down food, ants, rocks and spiders and see what happens.

People can come and go during an online game. New players join the smaller team, the ant of a player who leaves becomes
a normal ant, and the computer runs a colony that has no players.

# Try it on your computer

You need [Node.js][3], only to serve the files:

    cd Server
    node run.js

Then open <http://127.0.0.1:8088/>.

# Put it on the web

The `gh-pages` branch is what <https://rinum.github.io/OpenAnt/> shows. To put the game somewhere else, copy these from the
`Server` folder to any web space: `index.html`, `favicon.ico`, `css`,
`images`, `js` and `music`. There is no server program and no database.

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
* `Server/js/Game/View.js`: draws the world and moves the camera.
* `Server/js/Game/Food.js`: paints the food.
* `Server/js/Game/Net.js`: rooms, quick match, and moving a game to another player.
* `Server/js/openant.js`: puts it together, mouse, keys and the panel.
* `Server/js/Prime`: the small framework underneath.
* `Deprecated`: the first version, a desktop game in Python. The art and the music come from there.

Tests of the rules, and computer against computer:

    node test/sim.js
    node test/balance.js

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

# License

[GNU General Public License v3][6]. `peerjs.min.js` and `moment.min.js` are under the MIT license.

[1]: http://en.wikipedia.org/wiki/SimAnt
[3]: https://nodejs.org/
[4]: https://peerjs.com/
[5]: https://github.com/peers/peerjs-server
[6]: http://www.gnu.org/copyleft/gpl.html
