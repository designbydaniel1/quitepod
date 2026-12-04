# SimplePod

Just your podcasts. No ads, no noise.

## How it works
- **Welcome:** a short hello, then "What do you want to listen to?" Search any podcast, open it to check it's the right one, and tap Add.
- **Feed:** new episodes from the shows you added, newest first, with a Continue row for anything you started.
- **Series:** every show you follow, plus an Add a show tile. Tap a show for its episodes, or to stop following it.
- **Search:** the round button next to the tabs finds more shows to add. The + buttons on Feed and Series open it too.
- **Player:** mini player, then a full player you swipe down to close, with 15/30 second skips, speed, sleep timer, share and lock-screen controls.

## Notes
- Plain HTML, CSS and JavaScript with no build step. Host it on any static site (GitHub Pages works).
- Shows and episodes come from the free Apple Podcasts directory (iTunes Search API, loaded with JSONP so no server is needed). Audio streams from each show's own host.
- Your shows, listening positions and settings are kept in this browser only. There is no account.
- `render-icons.js` regenerates the PNG icons from `icon.svg` (`node render-icons.js`).
- Player, tab bar, glass styling and the swipe-down sheet are adapted from the Hashevaynu prototype.
