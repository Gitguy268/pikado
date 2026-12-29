# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changes since forking

This repository is a fork of [koneb71/pikado](https://github.com/koneb71/pikado) by Neiell Care L. Paradiang (MIT).

#### Added

- Find Face in Liquify: puts the face-aware sliders on a detected face, in the browser. Adds `onnxruntime-web` and the YuNet model (both MIT).
- A glass look for menus and dialogs, built on the design tokens of [LiquidGlass-UI](https://github.com/hwyuanzi/LiquidGlass-UI) (MIT), vendored in `src/vendor/`.
- `NOTICE`, `SECURITY.md`, this changelog, `CODEOWNERS`, an issue template configuration, CI and a Dependabot configuration.
- The LGPL-3.0 and GPL-3.0 licence texts for the HEIC decoder, in `public/licenses/`, so that they ship with every build.

#### Changed

- `CODE_OF_CONDUCT.md` is now the Contributor Covenant 2.1.
