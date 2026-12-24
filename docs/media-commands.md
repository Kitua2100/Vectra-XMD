# Hosted media commands

All media processing is local to the Vectra-XMD host. No third-party API key is required. Commands operate on media attached to the command message or quoted by it; they do not fetch arbitrary media from streaming-site URLs.

| Command | Purpose | Usage |
|---|---|---|
| `.sticker` | Convert a quoted image or short video to a WhatsApp sticker | Reply to media with `.sticker` |
| `.take` | Set sticker pack name and publisher metadata | Reply to a sticker with `.take PackName Author` |
| `.toimg` | Convert a quoted sticker to PNG | Reply to sticker with `.toimg` |
| `.emoji` | Render supplied text/emoji as a sticker | `.emoji ❤️` |
| `.ttp` | Render text as a sticker | `.ttp Hello` |
| `.attp` | Render animated text as a sticker | `.attp Hello` |
| `.mp3` | Extract audio from quoted video or convert quoted audio | Reply to media with `.mp3` |
| `.mp4` | Convert a quoted video to MP4 | Reply to video with `.mp4` |
| `.trim` / `.cut` | Extract a section from a quoted video | Reply with `.trim 5 20` (start and end in seconds or MM:SS) |
| `.reverse` | Reverse a quoted video | Reply to video with `.reverse` |
| `.compress` | Re-encode a quoted video at a smaller target quality | Reply to video with `.compress` |

Safety limits: inputs up to 32 MiB, outputs up to 48 MiB, video operations capped at 180 seconds (sticker video at 8 seconds), and subprocesses have a 45-second timeout. Temporary files are created in private temporary directories and removed after processing. FFmpeg, ImageMagick, WebP utilities and the existing `node-webpmux` dependency are used locally.
