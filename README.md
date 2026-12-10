# hs2-keymap

Remap macOS shortcuts in Hammerspoon 2 with Caps Lock as Hyper, per-app rules, and a local web editor.

[简体中文](README.zh-CN.md)

Hold Caps Lock and press `H`, `J`, `K`, or `L` to move the cursor. Give the same shortcut a different action in another app. Edit rules in your browser and apply them without reloading Hammerspoon 2.

## Table of Contents

- [Install](#install)
- [Usage](#usage)
- [Default mappings](#default-mappings)
- [Contributing](#contributing)
- [License](#license)

## Install

### Dependencies

- macOS with [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2/releases) running. The `hs2` command must be on your `PATH`.
- [Node.js](https://nodejs.org/) and npm to install and run the editor.

### Set up Hammerspoon 2

1. Install the CLI and print the package directory:

   ```sh
   npm install --global hs2-keymap
   printf '%s/hs2-keymap\n' "$(npm root --global)"
   ```

2. In the Hammerspoon 2 console, enter `hs.appinfo.configDir` to find the configuration directory. Copy `init.js` and `lib/` from the package directory into it, keeping their relative paths. **If you already have a configuration, back it up and merge the files instead of overwriting `init.js`.** npm does not change the Hammerspoon 2 configuration.
3. Grant Hammerspoon 2 Input Monitoring, Accessibility, and event-posting permissions, then reload its configuration. To verify a fresh setup, open a text field and hold Caps Lock while pressing `H`: the cursor should move left.

## Usage

### CLI

```sh
hs2-keymap
```

Open [http://127.0.0.1:47329/](http://127.0.0.1:47329/). The editor listens only on your Mac. Press `Ctrl+C` in the terminal to stop it; active mappings keep working.

If the editor reports that the keyboard listener is unavailable, check Hammerspoon 2's permissions, reload its configuration, then restart the CLI.

### Example: Caps Lock + U in TextEdit

1. In the **触发组合** (Trigger Combinations) list, select **⇪ Caps**, then select **U** on the on-screen keyboard.
2. In **应用（Bundle ID）** (App), enter `com.apple.TextEdit`. For **动作** (Action), choose **发送按键** (Send Keystroke) and select the left arrow (`←`).
3. Click **暂存规则** (Stage Rule), then **保存并应用** (Save and Apply). In TextEdit, place the cursor after some text and press Caps Lock + `U`. The cursor moves left. The TextEdit rule does not run in other apps.

Leave the app field blank for a global rule. When the same shortcut has both a global rule and a rule for the frontmost app, the app-specific rule wins. Actions can also type text, launch or focus apps, control media, arrange windows, switch Spaces, or invoke system functions.

Rules are saved to `keymap.json` in the Hammerspoon 2 configuration directory and take effect immediately.

## Default mappings

Hammerspoon 2 uses these mappings if `keymap.json` is missing or invalid:

| Shortcut | Sends |
| --- | --- |
| Caps Lock + `H` / `J` / `K` / `L` | `←` / `↓` / `↑` / `→` |
| `⌘1` | `⌃⇧Tab` |
| `⌘2` | `⌃Tab` |

Caps Lock no longer toggles capitalization. Caps Lock shortcuts with no matching rule use Hyper (`⌘⌥⌃⇧`).

## Contributing

For questions, bug reports, or proposed changes, contact the [npm package maintainer](https://www.npmjs.com/~surfwei). There is no public pull request channel listed. For bugs, include your macOS and Hammerspoon 2 versions, the shortcut, and steps to reproduce.

From a source checkout, copy or merge `init.js` and `lib/` as described in [Install](#install) and reload Hammerspoon 2. Run the mapping tests or start the editor from the checkout with:

```sh
pnpm test
pnpm run web
```

## License

`UNLICENSED` — this project does not declare a license.
