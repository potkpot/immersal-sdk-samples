# Immersal VPS for Web + Three.js (ContentPlacementSample parity)

This project is a Three.js web app structured to mirror Immersal's `ContentPlacementSample.unity` features.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Run dev server:

```bash
npm run dev
```

Open the printed URL in a mobile browser that supports getUserMedia/WebGL. Grant camera permission.

## Immersal integration

- Enter your Immersal `token` and `mapId` in the top bar.
- Press “Start localization” to begin. The app uses a thin wrapper `src/immersal.ts`.
- The current code has a fallback that emits identity pose if the web SDK is not present.

To integrate the official web SDK:

- Expose a global `window.ImmersalWeb` object (from the Immersal web SDK) that supports `start({ token, mapId, video, onPose })` and `stop()`, or adjust `src/immersal.ts` according to the official APIs.
- If you have Content API endpoints, set `baseUrl` when creating `ImmersalClient` so that list/create/update/delete hit your backend.

## Features

- Place object: adds a box at screen center using a ground-plane hit (y=0)
- Select: tap an object; center-select helpers on rotate/scale buttons
- Drag: press-hold and move on the canvas
- Rotate/Scale: buttons in the top bar
- Save: saves selected (or last placed) to Content API/localStorage
- Load/Update/Delete: controls in the content panel

## Notes

- This is a scaffold; replace the fallback with the real Immersal web SDK and Content API.
- For production, use HTTPS origins so camera access works on mobile.
- Chrome on Android is recommended. iOS WebXR may be limited.
