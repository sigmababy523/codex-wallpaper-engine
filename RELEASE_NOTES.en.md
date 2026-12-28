# Release Notes

Newest first. Installers and older versions: [Releases](https://github.com/sigmababy523/codex-wallpaper-engine/releases). Older versions are documented in [RELEASE_NOTES.md](RELEASE_NOTES.md) (Chinese).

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
