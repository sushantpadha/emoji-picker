# Emoji Picker (GNOME Shell extension)

A keyboard-first emoji picker for GNOME Shell. After setup, press
**Super+B**, search for an emoji, and press **Enter** to insert it into
the focused app.

![screenshot](docs/screenshot.png)

Built for Ubuntu 24.04 (GNOME 46). Works on Wayland and Xorg.

## Install

Download the ZIP from [release v0.1.0](https://github.com/sushantpadha/emoji-picker/releases/tag/v0.1.0).
Run this from the download directory.

```sh
gnome-extensions install emoji-picker@sushantpadha.github.io.shell-extension.zip
```

To install from a checkout instead, run `make install` from the repo root.

Set Super+B, then log out and back in on Wayland. On Xorg, press
**Alt+F2**, type `r`, and press **Enter**.

```sh
gsettings --schemadir "${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/emoji-picker@sushantpadha.github.io/schemas" \
  set org.gnome.shell.extensions.emoji-picker toggle-picker "['<Super>b']"
```

Enable the extension after the session reloads.

```sh
gnome-extensions enable emoji-picker@sushantpadha.github.io
```

`make prefs` opens the settings. `make log` follows the Shell log.
`make uninstall` removes it.

## Keys

| Key | Action |
| --- | --- |
| type | search names and keywords (`thumbs`, `joy`, `flag ind`) |
| ← → ↑ ↓, PgUp/PgDn, mouse wheel | move |
| Enter / click | type the emoji and close |
| Shift+Enter / Shift+click / right-click | queue it and keep picking; Enter types the whole queue |
| Tab, Shift+Tab, Alt+0…9 | switch section (Alt+0 = recently used) |
| Ctrl+C | copy to the clipboard instead of typing |
| Esc, click outside, the shortcut again | close |

It opens on "Recently used" once you have picked something.

## How the emoji gets into the app

The **Insert method** setting picks one of four:

- **Automatic** (default): types it directly when the app supports it,
  pastes it otherwise.
- **Type directly**: the Shell commits the text through the input method,
  the same way the on-screen keyboard's emoji panel does. Works for Wayland
  apps that speak text-input-v3 (GTK 3/4, Firefox, Chromium with
  `--enable-wayland-ime`). The clipboard is not touched.
- **Paste**: puts the emoji on the clipboard and presses Ctrl+V
  (Ctrl+Shift+V in known terminals) with a virtual keyboard, then puts your
  previous clipboard text back after 0.6 s. Used automatically on Xorg, for
  XWayland apps, and for Wayland apps without text-input-v3 (for example
  Qt 6.4 apps). Only text clipboard contents can be restored; an image on the
  clipboard is replaced.
- **Copy only**.

Ubuntu 24.04 with the NVIDIA driver starts an Xorg session by default.
`echo $XDG_SESSION_TYPE` shows which one you are on; both work.

## Settings

All in the preferences window, or with gsettings under
`org.gnome.shell.extensions.emoji-picker`: `toggle-picker`,
`insert-method` (`auto|commit|paste|copy`), `restore-clipboard`,
`skin-tone` (0 default, 1 light … 5 dark), `recent-emoji`.

## Development

```sh
make lint                                # eslint + schema check
tests/run-headless.sh                    # Wayland: headless Shell, real key events
SESSION=x11 tests/run-headless.sh        # Xorg on Xvfb
```

The test script starts a throwaway GNOME Shell with its own HOME, opens a
small GTK text field, drives the picker with a virtual keyboard and checks
what lands in the field (direct commit, queueing, skin tone, paste with
clipboard restore, an XWayland app, disable/enable, the preferences window).
Screenshots go to `/tmp/emoji-picker-test`.

Emoji data is Unicode 15.1 (matches Noto Color Emoji on 24.04) with CLDR 45
keywords. To regenerate:

```sh
python3 tools/gen-emoji-data.py /usr/share/unicode/emoji/emoji-test.txt \
  cldr/common/annotations/en.xml cldr/common/annotationsDerived/en.xml \
  emoji-picker@sushantpadha.github.io/data/emoji.json
```

`emoji-test.txt` comes from the `unicode-data` package; the CLDR files from
github.com/unicode-org/cldr.

### Layout

- `extension.js`: enable/disable, shortcut, builds the pop-up at idle.
- `picker.js`: the pop-up. A fixed 10×7 grid of cells that are relabelled
  as you scroll or search, so nothing is created per emoji.
- `emojiIndex.js`: data loading and ranked search (~0.5 ms per query).
- `inserter.js`: input-method commit with paste fallback.
- `prefs.js`: preferences (libadwaita).
