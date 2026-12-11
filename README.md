<div align="center">
  <img src="src-tauri/icons/icon.svg" width="80" height="80" alt="Z-Stego"/>

  <h1>Z-Stego</h1>

  <p>
    <a href="https://github.com/TheHolyOneZ/ZStego/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-2b2b2b?style=flat-square" alt="License: GPL-3.0"/></a>
    <a href="https://zsync.eu/zstego/"><img src="https://img.shields.io/badge/download-zsync.eu%2Fzstego-f0449a?style=flat-square" alt="Download"/></a>
    <img src="https://img.shields.io/badge/version-0.1.1-2b2b2b?style=flat-square" alt="Version 0.1.1"/>
    <img src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-2b2b2b?style=flat-square" alt="Platform"/>
    <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%2B%20Rust-2b2b2b?style=flat-square" alt="Built with Tauri v2 + Rust"/>
  </p>

  <p><strong>Hide an encrypted file or message in the low bits of an image or a recording, on your own machine.</strong></p>

  <p>
    <a href="https://zsync.eu/zstego/">Website and download</a> ·
    <a href="https://zsync.eu/zstego/docs/">Documentation</a> ·
    <a href="https://zsync.eu">More projects</a>
  </p>
</div>

---

## What is Z-Stego?

Z-Stego is a desktop app for **steganography**, hiding data inside ordinary files. It compresses your file or message with zstd, encrypts it, and writes it into the least significant bits (LSB) of a picture or a sound.

At a depth of 1 bit, every value it touches changes by at most one step: 1 in 256 for an 8-bit image, 1 in 65,536 for 16-bit audio. You cannot see or hear that. A statistical test of the low bits can still find LSB embedding, so Z-Stego hides that data exists from a casual look, not from a forensic lab.

The app works offline. It makes no network requests, has no accounts and no telemetry, and its fonts are bundled.

> [!IMPORTANT]
> Z-Stego is built for privacy and security research. Use it responsibly and within the laws of your country.

---

## Features

| Feature | Details |
|---|---|
| **Encryption** | AES-256-GCM or ChaCha20-Poly1305. The payload and its header are both authenticated, so a changed file is refused, not misread. |
| **Key derivation** | Argon2id with 64 MiB of memory, 3 passes and a random 16-byte salt per file. New files need a password of at least 8 characters. |
| **No signature** | The password, plus an optional shuffle seed, decides which values carry the bits. Nothing in a file says it holds data until the right password opens it. |
| **Compression** | zstd shrinks the payload before it is encrypted. A hidden file keeps its name. |
| **Images** | PNG, BMP and JPEG carriers, saved as PNG or BMP. Gray, RGB and transparent images keep their channels, and the alpha channel is never changed. 1 to 4 bits per value. |
| **Audio** | 8, 16, 24 and 32-bit PCM WAV, and FLAC as a source. Only the low bits of each sample change. The result is saved as WAV. Float WAV and lossy formats such as MP3 are refused. |
| **Checked output** | Every saved file is read back and compared before Encode reports success. |
| **Analysis** | Bit planes per channel, a low-bits view, red, green and blue histograms with a log scale, a table of each pixel's bits, a loupe, a waveform for audio, and Compare, which shows exactly what changed between a saved file and its original. |
| **Test bench** | 14 real encode and decode checks on any carrier, including that a wrong password or a missing seed opens nothing. |
| **Offline** | No network requests and a strict content security policy. |

Files made with 0.1.0 still open. Their header is readable without the password, so encode them again with 0.1.1 to hide that they carry data.

---

## How a file is laid out

From 0.1.1 on (container version 2):

1. A random 16-byte salt sits in the lowest bit of the first 128 values.
2. Argon2id turns the password and the salt into a key. HMAC-SHA256 splits it into a header key, a payload key and an order key. The shuffle seed, when you use one, goes into the order key.
3. The order key seeds ChaCha8 (`rand_chacha`), which drives a Fisher-Yates shuffle over every remaining value, so the bits land in an order only the password can rebuild.
4. A 20-byte header (version, cipher, depth, payload length, nonce) is sealed with ChaCha20-Poly1305 and written at 1 bit per value.
5. The compressed payload is sealed with the chosen cipher, with the header as associated data, and written at the chosen depth.

The Argon2id settings belong to the format version, so they are not stored in the file. A later version can raise them and still read older files.

---

## Download

Installers are at **[zsync.eu/zstego](https://zsync.eu/zstego/)**.

| Platform | Format | Architecture |
|---|---|---|
| Linux | `.deb` | amd64 |
| Linux | `.rpm` | x86_64 |
| Linux | `.AppImage` | amd64 |
| Windows | `.exe` (NSIS) | x64 |
| Windows | `.msi` | x64 |
| macOS | `.dmg` | Apple Silicon (aarch64) |
| macOS | `.dmg` | Intel (x64) |
| macOS | `.dmg` | Universal |

> [!TIP]
> On a Mac and not sure which one to pick? The **Universal** DMG runs on both Apple Silicon and Intel.

---

## Tech stack

| Component | Role |
|---|---|
| **Tauri v2** | App shell and IPC |
| **Rust** | Everything that touches your data: formats, embedding, cryptography |
| **React and TypeScript** | Interface, with GSAP for motion |
| **Vite** | Build tooling |
| **AES-256-GCM, ChaCha20-Poly1305** | Authenticated encryption |
| **Argon2id** | Password-based key derivation |
| **zstd** | Payload compression |
| **Geologica, Spline Sans Mono** | Bundled fonts |

---

## Build from source

### Prerequisites

- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) 22+
- [pnpm](https://pnpm.io/) 9+
- Tauri v2 system dependencies, see the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/)

### Steps

```bash
git clone https://github.com/TheHolyOneZ/ZStego.git
cd ZStego
pnpm install
```

```bash
pnpm tauri dev      # development build with hot reload
pnpm tauri build    # release build and installers
```

```bash
cd src-tauri && cargo test    # format, crypto and round-trip tests
```

> [!NOTE]
> On Linux you need a few extra system packages (`libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev` and others). The full list is in the [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux).

---

## Documentation

Guides for encoding and decoding, the encryption, the formats and the technique are at **[zsync.eu/zstego/docs](https://zsync.eu/zstego/docs/)**.

---

## Author

Made by **[TheHolyOneZ](https://zsync.eu)**. More projects at **[zsync.eu](https://zsync.eu)**.

---

## License

Z-Stego is free software under the **GNU General Public License v3.0**. You may use, study, change and share it under the same terms.

```
Copyright (C) 2026 TheHolyOneZ
```

See [LICENSE](LICENSE) for the full text.
