# MC BlueBridge – Web Management Interface

The official web-based management interface for **MC BlueBridge** and **MC BlueBridge Lite**.

MC BlueBridge is an open-source Bluetooth controller adapter built for the Raspberry Pi Pico 2 W and Pico W, designed to provide low-latency wireless controller connectivity.

The web interface allows users to configure and manage their adapter directly from a compatible web browser, without installing additional software.

## Live Website

https://bluebridge.mistercompanion.org

## Features

- Bluetooth controller pairing and management
- Controller renaming and removal
- Button remapping and controller profiles
- Controller-specific presets
- USB output mode configuration
- Per-controller output overrides
- Turbo and macro configuration
- Controller-specific settings
- Firmware updates via USB
- Device diagnostics and troubleshooting
- Support for MC BlueBridge and MC BlueBridge Lite

Some features are exclusive to the full version of MC BlueBridge due to the hardware limitations of the original Raspberry Pi Pico W.

## Browser Compatibility

USB communication requires a browser that supports the Web Serial API, such as:

- Google Chrome
- Microsoft Edge
- Opera (GX)
- Compatible Chromium-based browsers

Bluetooth communication requires a browser that supports the Web Bluetooth API, such as Google Chrome on Android, Chrome or Edge on desktop, or a Web Bluetooth browser such as Bluefy on iOS. The adapter is only visible over Bluetooth while no controller is connected.

## About This Repository

This repository contains the source code for the MC BlueBridge web management interface. The adapter firmware is maintained separately.

By making the source code publicly available, I hope to encourage community involvement, improvements and contributions to the MC BlueBridge ecosystem.

## Contributions

Community contributions are welcome! Feel free to submit pull requests, report bugs or suggest improvements through GitHub Issues.

## Related Projects

- MC BlueBridge
- MiSTer Companion
- MiSTer Companion Mobile
- MiSTer Companion Remote Daemon

## Support the Project

MC BlueBridge is developed and maintained independently. If you enjoy my work and would like to support its continued development, you can do so through:

- [Patreon](https://www.patreon.com/Anime0t4ku)
- [MiSTer Companion Website](https://mistercompanion.org)

## Developer

Developed and maintained by **Anime0t4ku**.
