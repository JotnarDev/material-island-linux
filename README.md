<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lockup-horizontal-color-dark.svg">
    <img src="brand/lockup-horizontal-color.svg" height="84" alt="Material Island">
  </picture>
</p>

<p align="center"><b>The Material Island, now on the Linux desktop.</b><br>
A dynamic island for the GNOME desktop, with Material 3 Expressive shapes and springs.</p>

Sister project of [Material Island for Android](https://github.com/JotnarDev/material-island).
It is a GNOME Shell extension (GNOME 46, X11 and Wayland) that floats at the bottom centre of
the screen (the top bar is already up there), grows upwards and changes shape for whatever is
happening. It steps aside while Activities is open, so it never covers the dash:

| Activity | Compact | Expanded |
|---|---|---|
| **Music** (any MPRIS player: Spotify, Firefox, Chromium, Rhythmbox, mpv…) | album art · title · equaliser | art, title, artist, live progress, previous / play-pause / next |
| **Notifications** | — | banner with app icon, title, text, close and up to 3 actions |
| **Volume, brightness, keyboard light, layout switch** | icon · level bar · value | — |
| **Battery** | charging / charged / on battery / low (20 % and 10 %) | — |

- Click the compact island to open it; click outside (or move the mouse away) to close it.
- Notifications keep GNOME's rules: Do Not Disturb, low-urgency, full-screen and per-app
  banner settings all still apply, and everything still lands in the calendar list.
- Size changes are driven by real damped springs (`src/spring.js`), not fixed curves.
- No network access. Works out of the box; everything below is optional.

## Settings

Open them from the **Extensions** app (gear next to Material Island), or **right-click the island**.
Every change is applied live, with a short preview on the island.

- **Position:** bottom or top edge, left / centre / right, distance from the edge and the side,
  pill height, hide in Activities.
- **Colours:** presets (Material, Ink, Light, Mint, Sunset, Lavender) or your own background and
  accent, plus background opacity. Text colour follows the background automatically.
- **Activities:** turn music, notifications, volume/brightness and battery on or off (off gives the
  job back to GNOME), and how long notifications stay.

From a terminal: `gsettings --schemadir src/schemas set org.gnome.shell.extensions.material-island position top`.

## Install (from source)

```sh
./install.sh                                   # symlinks src/ into ~/.local/share/gnome-shell/extensions
# X11: Alt+F2, type r, Enter.  Wayland: log out and back in.
gnome-extensions enable material-island@jotnar
```

## Code map

| File | What it does |
|---|---|
| `src/extension.js` | enable/disable, wires the sources to the island |
| `src/island.js` | the island: picks what to show (transient > highest priority), morphs, hover/click |
| `src/spring.js` | spring physics (M3 Expressive spatial spring) |
| `src/ui.js` | shared pieces: art, level bar, equaliser, buttons |
| `src/sources/media.js` | MPRIS players over D-Bus, art cache in `~/.cache/material-island/art` |
| `src/sources/notifications.js` | takes over `MessageTray._showNotification` |
| `src/sources/osd.js` | takes over `Main.osdWindowManager.show` |
| `src/sources/power.js` | UPower display device |
| `src/stylesheet.css` | layout, type and default colours |
| `src/theme.js` | turns the chosen colours into a generated stylesheet (auto text contrast) |
| `src/prefs.js`, `src/schemas/` | the settings window and its keys |

## Testing without touching your session

```sh
MUTTER_DEBUG_DUMMY_MODE_SPECS=1280x720 dbus-run-session -- gnome-shell --nested --wayland
```

`MATERIAL_ISLAND_EXPAND=media` opens the music card on its own (handy with no mouse in the nested shell).

## License

MIT
