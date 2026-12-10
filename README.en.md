# hs2-keymap — Keyboard remapping for Hammerspoon 2

[简体中文](README.md) · English

Turn Caps Lock into navigation keys or give the same shortcut different actions in different apps. `hs2-keymap` gives Hammerspoon 2 on macOS a local browser editor. Save changes and use them immediately, without editing JavaScript or reloading Hammerspoon 2.

- **Global and per-app mappings:** Use regular keys or modifiers as triggers. When both rules match, the frontmost app's rule takes priority.
- **More than keystrokes:** Type text, launch or focus apps, control media and volume, arrange windows, switch Spaces, or trigger system functions.
- **Local settings:** The editor listens only on `127.0.0.1` and saves rules to `keymap.json` on your Mac. Mappings keep working after the editor is closed.

## Quick start

You'll need macOS and a running Hammerspoon 2 instance. To install and launch the editor via npm, you'll also need Node.js, npm, and the `hs2` command on your `PATH`.

1. Install the command:

   ```sh
   npm install -g hs2-keymap
   ```

2. Run `npm root -g` and find the `hs2-keymap` folder inside the reported directory. Copy `init.js`, `lib/`, and `web/` from that folder into your Hammerspoon 2 configuration directory, keeping their layout. To find that directory, check `hs.appinfo.configDir` in the Hammerspoon 2 console. Back up and merge any existing configuration rather than overwriting `init.js`. Installing with npm does not modify your Hammerspoon 2 configuration directory.
3. Grant Hammerspoon 2 the required Input Monitoring, Accessibility, and event-posting permissions, then reload the configuration. To check that it's active, hold Caps Lock and press `H` / `J` / `K` / `L` to send arrow keys.
4. Run `hs2-keymap` from any directory and open the [local settings page](http://127.0.0.1:47329/). Press `Ctrl+C` or close the terminal tab running the command to stop the server. Active mappings stay in effect.

If you're working from source, put `init.js`, `lib/`, and `web/` in your configuration directory and reload. Then run `pnpm run web` from the source directory to launch the same editor without installing the global command.

## Edit mappings

1. Select or create a trigger combination, then choose the key to map. For example, try `Caps Lock` + `U` for an action in your preferred editor.
2. Choose an action. Leave the app field blank to make the rule global, or enter an app's bundle ID to apply the rule only when that app is in front.
3. Click **暂存规则** (Stage Rule), then **保存并应用** (Save and Apply). Rules are written to `keymap.json` in the configuration directory and take effect without a reload. If the file is missing or unreadable, Hammerspoon 2 uses the built-in mappings.

The **系统功能** (System Functions) group includes display brightness, keyboard backlight, Mission Control, Spotlight, Dictation, Do Not Disturb, Launchpad/Apps, input source switching, Emoji & Symbols, and Lock Screen. Brightness and backlight require supported hardware. To use Dictation, enable it in System Settings and focus a text field that supports it. Spotlight and input source switching use your macOS keyboard shortcut settings. Do Not Disturb uses Control Center and supports English, Simplified Chinese, and Traditional Chinese.

If the editor reports that the keyboard listener is unavailable, check the permissions, reload Hammerspoon 2, and start the editor again.

## Built-in mappings

| Shortcut | Sends |
| --- | --- |
| `Caps Lock` + `H` / `J` / `K` / `L` | `←` / `↓` / `↑` / `→` |
| `⌘1` | `⌃⇧Tab` |
| `⌘2` | `⌃Tab` |

Caps Lock no longer toggles capitalization. Caps Lock combinations without a custom rule still work as Hyper (⌘⌥⌃⇧).

## Development

- [`init.js`](init.js): loads the configuration and starts the keyboard listener.
- [`lib/keymap.js`](lib/keymap.js): defines the built-in mappings, validates rules, and matches keystrokes.
- [`web/`](web/): local settings page.

Run the key mapping tests:

```sh
pnpm test
```
