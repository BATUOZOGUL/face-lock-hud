# Face Lock HUD

Finds every face in a webcam picture and puts an animated frame around it, like the display of a camera drone. Each face keeps its own number while it moves.

Everything runs in the browser with [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector). No picture leaves the computer. The app **detects** faces and does not recognise them: it cannot tell who somebody is.

![Three outlined heads, each inside a frame with its own number](docs/overlay.png)

_The overlay on three drawn heads, positioned by hand for this picture. With a camera, the detector supplies the positions and a confidence score appears as well._

## Run it

You need Node.js 22 or newer and a webcam.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and allow the camera. The installation downloads the detection model once. After that the app works offline.

Without a webcam, http://localhost:5173/?selftest=1 runs the real detector, tracker and drawing code on a test picture and lists what passed. The picture is loaded from MediaPipe.

| Command | What it does |
| --- | --- |
| `npm test` | 47 unit tests for positions, tracking and smoothing |
| `npm run lint` | Lints the code |
| `npm run build` | Checks the types and builds the app |

## How it works

```mermaid
flowchart LR
  A[Webcam] --> B[MediaPipe face detector]
  B -->|about 24 times a second| C[Tracker]
  C --> D[Smoothing]
  D -->|every screen refresh| E[Canvas]
```

- **Tracking is written for this project.** The detector returns separate boxes for each picture and does not know which box belongs to whom. The tracker compares how much boxes overlap between pictures and gives each face a number. A face that leaves and returns gets a new one.
- **Detection and drawing run at different speeds.** Detecting is expensive, so it runs about 24 times a second. Drawing follows the screen and fills in the movement between two detections.
- **Smoothing adapts.** It is strong when a face is still, which removes jitter, and weak when it moves, which avoids lag.
- **Positions are stored as fractions of the picture,** so the frames stay on the faces at every window size.
- **React does not draw the frames.** They are on a canvas. React only updates the small panel with the frame rate, four times a second.

| Folder | Contents |
| --- | --- |
| `src/camera` | Permission and the video stream |
| `src/detection` | Detector, tracker and smoothing |
| `src/overlay` | Drawing |
| `src/geometry` | From picture positions to screen positions |
| `src/engine` | The single animation loop and the shared state |

## Limits

- The model is made for faces within about two metres of the camera.
- Tracking uses position only. If two people cross close to each other, their numbers can swap.
- Browsers only allow the camera on `localhost` or over HTTPS.
