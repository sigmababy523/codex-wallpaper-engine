# Release Notes

Newest first. Installers and older versions: [Releases](https://github.com/sigmababy523/codex-wallpaper-engine/releases). Older versions are documented in [RELEASE_NOTES.md](RELEASE_NOTES.md) (Chinese).

## 2.4.3 · Optimizations and lower overhead

- Native-mode wallpaper entry is now the same 36×36 top-right icon button as glass mode, unchanged after reload.
- File preview text and the minimize / maximize / close buttons follow the light/dark setting.
- Glass effect now reaches into file previews (Shadow DOM).
- Less overhead: supervisor process check drops from up to 3 tasklist calls to 1 per tick; injector page-list requests drop from 2 to 1 per probe; version info is cached by file change, so update-status polling no longer re-reads the file.

## 2.4.2 · True zero-injection native mode + performance cleanup

- Native mode reworked: switching to native now removes the injected styles, nodes and globals from the page and stops its timers and observers; the injector also removes the new-document scripts and bridge and closes all CDP connections, so the page runs as if the plugin were never installed.
- Native mode is remembered: reloads and restarts no longer re-inject.
- A small "Wallpaper" chip stays available in native mode (even after a reload), and the Start menu gains a "Restore Codex Wallpaper (after Native Mode)" shortcut.
- Fixed switching back from native being reverted by a stale config snapshot; wallpaper and glass return after restoring.
- Performance cleanups: host route lookup is indexed instead of scanning the route table; injector RPC timers are cleared when responses arrive; native-mode config reads are cached by file change; build scripts resolve terser from npm dependencies instead of a machine-local temp folder.

## 2.4.1 · Fix leftover Edge processes from auto preview

- Fixed headless Edge / Chrome processes and temp profile folders piling up during automatic wallpaper previews: leftovers are cleaned before each batch, and no new browser launches until cleanup succeeds.
- Closing a preview browser now ends the whole process tree and verifies both processes and temp folder are gone; preview browsers still running when the host exits are ended synchronously.
- Leftover cleanup now only touches headless Edge / Chrome processes carrying a preview profile, so other processes that merely mention the prefix on their command line are left alone.
- Local wallpapers without a usable capture source no longer trigger repeated preview attempts.

## 2.4.0 · Simplified Chinese / English UI

- The installer now offers a **Simplified Chinese / English** language choice; the install and uninstall screens follow the selected language.
- Full English interface: the client panel, the built-in update page, the installer / uninstaller screens and the release notes are all available in English, and the client switches to English when you pick English in the installer.
- Update prompts and release notes follow the selected language: an English interface receives English notes, a Chinese interface keeps the existing Chinese notes.
- Chinese behavior and wording stay unchanged.
- Minor UI copy cleanup so both languages read consistently.
