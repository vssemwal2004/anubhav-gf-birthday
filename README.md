# Birthday Surprise

A 3D birthday surprise website with a private admin studio.

- **`/`**: the surprise. A real-time 3D gift box (Three.js) opens into fireworks, confetti, rising balloons and floating hearts. After that come her name, a love letter typed out live, a 3D memory timeline, a spinning photo carousel, flip-card "reasons", balloons from friends she pops to read their messages, and a cake she can blow out (with a button or a real breath into the microphone).
- **`/admin`**: the Birthday Studio. You can add, edit, delete and reorder every piece of content, upload photos and a song, choose one of six theme templates, fine-tune the colors, choose which sections to show, and lock the site until her birthday.

## Run it

```bash
npm install
npm start
```

Open http://localhost:3000/admin. On the **first run**, the server console prints a temporary admin password. Log in, then set your own password under **Security**.

Forgot the password? Restart the server once with `ADMIN_PASSWORD=your-new-password npm start` (PowerShell: `$env:ADMIN_PASSWORD="..."; npm start`). That password replaces the stored one.

## Sound control

Everything she hears is set in **Admin → Sound & music**:

- **Song:** upload, remove, pause without deleting, and set the volume. It fades in when the gift opens.
- **Master switch and volume** for all sound effects, plus whether she sees a "Sound on/off" button.
- **Six effects:** firework booms, rocket whistle, confetti cannon, balloon pops, magic chime and whoosh. Each has its own on/off switch, volume and **Test** button, and you can upload your own clip to replace the built-in synthesized sound.
- **Play the reveal sequence** previews the opening moment with your current, unsaved settings.

## How it works

| Part | Tech |
| --- | --- |
| Server | Node + Express 5, JSON file store (`data/db.json`), uploads in `uploads/` |
| Auth | scrypt-hashed password, HMAC-signed tokens (12 h), login rate limiting |
| 3D scene | Three.js: physical materials, environment lighting, raycast gift click |
| Effects | Custom 2D fireworks canvas, canvas-confetti, WebAudio-synthesized sounds |
| Admin | Vanilla JS modules, no build step |

The surprise lock is enforced **on the server**. Before midnight on the birthday (server time), `/api/site` returns only what the countdown needs, so the content can't be found in the page source. While logged in as admin, use **Preview surprise** to see the full site anyway.

## Deploying so she can open it

Any Node host with a **persistent disk** works, for example a small VPS, Render or Railway with a volume. Two things to keep in mind:

1. `data/` and `uploads/` must survive restarts and redeploys. Serverless or ephemeral hosts will lose them. To keep them on a mounted volume, set the `DATA_DIR` and `UPLOAD_DIR` environment variables to paths on that volume.
2. Serve it over **HTTPS**. The microphone feature and login security depend on it.

Back up `data/db.json` and `uploads/` before the big day.

## Limits worth knowing

- One admin account and one site. It isn't built to host several birthdays.
- The JSON file store suits one person editing. It isn't designed for many concurrent writers.
- Uploads accept JPG, PNG, WEBP, GIF, AVIF and MP3, M4A, OGG, WAV, AAC, up to 25 MB each. SVG is rejected on purpose because it can carry scripts.
- On devices without WebGL, the 3D layer is skipped and the rest of the experience still works.
