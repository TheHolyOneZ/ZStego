# Changelog

## 0.1.1

Z-Stego now only offers what really works, hides files better, keeps audio clean and has a new look built around the carrier.

- Files made with 0.1.1 carry no readable signature. Before, the first bits of every file spelled out "ZSTEGO" with the cipher, depth and payload size, so any script could tell a file held hidden data. Now the password, and the shuffle seed if you use one, decides which values carry the bits, and the header is encrypted and checked along with the payload. Files from 0.1.0 still open.
- The algorithm picker is gone. DCT, Phase coding, Echo hiding and Spread spectrum were never built: every file was plain LSB with a different name written into it. Encode now offers what works: a depth of 1 to 4 bits, AES-256-GCM or ChaCha20-Poly1305, and an optional shuffle seed.
- WAV audio is no longer damaged. 0.1.0 changed bit 8 of every sample as well as the lowest bits, which is audible noise. Only the low bits of each sample change now, by at most 1 step at 1 bit.
- 24-bit and 32-bit WAV files keep their depth and sound. 0.1.0 cut them down to 16 bits, and float WAV came out nearly silent. 8, 16, 24 and 32-bit PCM work. Float WAV is refused with a clear message.
- FLAC files work as carriers. The result is saved as WAV, and a lossless copy of that WAV, such as one turned back into FLAC, still decodes. MP3 is refused up front, because lossy audio cannot keep hidden bits.
- The save dialog offers .png or .bmp for images and .wav for audio. Before, an audio carrier was saved as .png by default and could never be decoded. Saving over the original carrier is refused.
- Every saved file is read back and checked before Encode reports success. The progress shown is the real step the app is on, not a timer.
- Images keep their own channels. An RGB or grayscale picture no longer gains an alpha channel, and the alpha channel of a transparent image is never touched.
- The room shown for 3 bits was the 4-bit figure. Each depth now shows its own room, after the space the header needs.
- Encode shows the real size of the saved file. "Output size" used to show the capacity.
- Text messages are no longer written to the temp folder in plain text. Decode shows a revealed message or file in the app first, and you choose whether to save it. A hidden file keeps its name.
- Decode no longer shows Encode's errors, and opening a WAV no longer leaves the previous image on screen.
- Show in folder works on Windows and Linux.
- Passwords must be at least 8 characters for new files. The key now comes from Argon2id with 64 MiB of memory and 3 passes.
- The shuffle seed can be any text. Long numbers no longer lose digits.
- A damaged or crafted file can no longer make the app run out of memory.
- Analyze has bit planes for each channel, a low-bits view, a histogram in real red, green and blue with a log scale, a table of each pixel's bits, a waveform for audio, and Compare, which shows exactly what changed between a saved file and its original.
- The test bench runs 14 real checks on images and on audio, including that a wrong password or a missing seed opens nothing.
- New look: a neutral gray window so the carrier's colors read true, the carrier as the center of every page, a loupe that shows each pixel's bits (press L), new icons, and light and dark themes. About moved into Settings.
- Settings work and are kept between starts: theme, text size, motion, loupe, the cipher for new files and the folder the save dialog opens in. Strip EXIF and Default algorithm are gone, because saved images never carried metadata and LSB is the only method.
- No network requests. Fonts are bundled with the app instead of loaded from Google Fonts, and a strict content security policy is set.
