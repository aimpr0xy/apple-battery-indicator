# Apple Device Battery Indicators

A GNOME Shell 50 extension that shows a separate top bar battery level indicator for each connected Apple HID device (Magic Keyboard, Magic Mouse, Magic Trackpad, AirPods/headphones, etc.).

Built with GJS following the [GJS Guide](https://gjs.guide/guides/gjs/intro.html).

## Files

- `metadata.json` — Extension metadata targeting GNOME Shell `50` (`uuid: apple-battery-indicator@local`).
- `extension.js` — ESM extension using GNOME Shell 50 APIs (`orientation: Clutter.Orientation.HORIZONTAL`, `PanelMenu.Button`, and `PopupMenu`).
- `stylesheet.css` — Minimal panel spacing, low-battery (`<= 15%`) highlight, charging icon tint, and menu detail styling.
- `.oxlintrc.json` — `oxlint` configuration tailored for GJS / GNOME Shell 50 ESM code.

## How it works

- Scans `/sys/class/power_supply` every 10 seconds (and on demand via **Refresh** in each menu) for battery devices whose HID symlink resolves to Apple's vendor ID (`004C`), covering Bluetooth (`0005`) and USB (`0003`) connections without hardcoding MAC addresses.
- Creates a separate top bar indicator per connected device (device-type icon + percentage, plus a charging icon when charging) and removes it automatically when the device disconnects.
- Clicking an indicator opens a menu showing:
  - Full device name
  - Battery icon, percentage, and status (`Charging`, `Discharging`, `Full`, etc.)
  - Connection type and vendor/product ID (`004C:xxxx`)
  - A **Refresh** button

## Detected devices (example)

- `MICAEL ANDRÉ’s Magic Keyboard` — `99%`, `Discharging`, `Bluetooth` (`004C:029A`)
- `MICAEL ANDRÉ’s Magic Mouse` — `61%`, `Discharging`, `Bluetooth` (`004C:0269`)

## Enable on GNOME Shell (Wayland)

Because GNOME Shell on Wayland only picks up newly created extension directories after a new session:

1. Log out and log back in.
2. Enable the extension:
   ```bash
   gnome-extensions enable apple-battery-indicator@local
   ```

To check status or logs:

```bash
gnome-extensions info apple-battery-indicator@local
journalctl --user -b /usr/bin/gnome-shell | grep -i apple-battery
```

## Linting

Run `oxlint` against the extension:

```bash
oxlint
```

Rules are configured in `.oxlintrc.json` (categories: `correctness` and `suspicious` as errors, `perf` and `pedantic` as warnings, plus `unicorn` plugin, `eqeqeq`, `no-var`, `prefer-const`, `no-undef`, `no-unused-vars`, `no-shadow`, `no-console` allowing `warn`/`error`, `require-unicode-regexp`, `max-lines-per-function: 50`, and `max-classes-per-file: 2`, with GJS globals declared and `no-underscore-dangle` disabled for GObject conventions).
