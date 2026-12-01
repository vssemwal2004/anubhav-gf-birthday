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

## Photo cropping (every upload)

Every photo upload opens a cropper first. It works like Instagram or WhatsApp: the frame stays fixed while you drag the photo and zoom it with the slider, mouse wheel or a pinch. The photo always fills the frame, and only the final crop is uploaded. Each upload offers the shapes that fit where the photo appears; the first is the default:

| Upload | Shapes | Saved size |
| --- | --- | --- |
| Her hero photo | **Circle**, Square (the site frames her photo the same way) | 512×512 |
| Birthday buddy photo | **Circle** | 512×512 |
| Memory photo | **Landscape 16:10**, Square, Portrait 4:5, Original | 1600 px long edge |
| Gallery photo | **Portrait 3:4**, Square, Landscape 4:3, Original | 1600 px long edge |

- **Several gallery photos at once:** they're cropped one after another ("Crop photo 2 of 5"). The last shape you picked is remembered, **Skip photo** leaves one out, and **Cancel** stops the batch.
- **Adjust:** re-crops a photo that's already uploaded.
- **GIFs:** uploaded without cropping, so the animation is kept.
- **Pasted https:// image links:** used as-is.

The cropper is a reusable module, [public/js/image-cropper.js](public/js/image-cropper.js), built on Cropper.js v1:

```js
import { openImageCropper, FRAMES, CROP_SKIPPED } from './image-cropper.js';

const result = await openImageCropper(file, {
  frames: [FRAMES.circle, FRAMES.square], // or your own { id, label, aspectRatio, shape: 'round' | 'rect' }
  frame: 'circle',                        // initially selected
  outputSize: 512,                        // long edge in px
  onSave: async (croppedFile, { frame }) => uploadAndReturnUrl(croppedFile), // throw → error shown, modal stays open
}); // → onSave's result, null if cancelled, or CROP_SKIPPED (with allowSkip: true)
```

To change the shapes of an upload, edit the `CROP` presets at the top of `admin.js`.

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
