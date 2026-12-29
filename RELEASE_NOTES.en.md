# Release Notes

Newest first. Installers and older versions: [Releases](https://github.com/sigmababy523/codex-wallpaper-engine/releases). Older versions are documented in [RELEASE_NOTES.md](RELEASE_NOTES.md) (Chinese).

## 2.4.3 · Unified entry, theme-aware contrast, more cleanup

- The native-mode wallpaper entry now matches glass mode: the same 36×36 icon button at the top right (same hover tooltip and click-to-restore), instead of a small "Wallpaper" pill in the bottom-left corner; it stays the same after a reload.
- File preview text now follows the app's light/dark setting (light text on dark, dark text on light), and the glass effect for panels and file previews reaches into Shadow DOM, so previews no longer sit on an opaque slab.
- The minimize / maximize / close buttons at the top right now follow light/dark switches as well.
- Lighter background work: the supervisor merges up to three tasklist calls per check into one; the injector fetches the page list once per probe cycle; version info is cached by file signature so update-status polling no longer re-reads and re-parses the file each time.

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
