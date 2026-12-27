# x40: a hands-first viewer for robot models

Date: 2026-12-27
Status: first version built. The research came first, then the build.

## Goal

Open any robot or 3D model file in the browser and look at it from every side with bare hands, using the laptop camera. The mouse and keyboard do everything the hands do.

Done means:

1. URDF, xacro, SRDF, SDF and MuJoCo files load, along with their meshes, plus plain mesh files. Checked on real robots, not only our own drone sample.
2. Turn, zoom, move, select, explode and pose all work by hand and by mouse.
3. With nothing selected, the interface covers less than a tenth of a laptop screen.
4. Hand detection never blocks drawing.

## What the research says, and what we do about it

| Finding | Source | Decision |
|---|---|---|
| Figma tried floating side panels and reverted: they cramped the canvas and slowed people down. Fixed panels plus a one-key "minimise" won. Unlabelled controls were a deal breaker for accessibility. | [Figma on UI3](https://www.figma.com/blog/our-approach-to-designing-ui3/) | Side panels are docked and closed until asked for. The model recentres in the space that is left. One key hides everything. Every control has a visible name or a tooltip. |
| Shapr3D builds its interface around the current action, keeps a few fixed anchors, and enlarged labels and icon weight. | [Shapr3D](https://shapr3d.com/blog/behind-the-shapr3d-user-interface-refresh) | Three anchors: file (top left), hands (top right), dock (bottom). Details appear only when a part is selected. |
| Prefer standard gestures, avoid custom ones, never require a specific hand, show feedback that predicts the result, and always offer another way. Tap selects, pinch-drag moves, two hands pinched zoom. | [Apple gesture guidelines](https://developer.apple.com/design/human-interface-guidelines/gestures) | Same vocabulary, either hand. The ring at the fingertip closes as the fingers do. |
| Raised, stretched arms tire quickly. A bent arm between waist and shoulder costs least, and relative input lets people start from rest. | [Consumed Endurance](https://www.lri.fr/~anab/teaching/evaluation/papers/consumed-endurance.pdf) | All dragging is relative, so it can start from wherever the hand rests. Pointing is not: see the lesson below. |
| Hands in view trigger things by accident. A 250 ms filter plus a stricter threshold cut false postures from 4.3% to 0.68%. Small targets fail: 18% errors at 40 mm against 6% at 160 mm. | [Gunslinger](https://www.lri.fr/~anab/teaching/evaluation/papers/gunslinger.pdf) | One open hand never changes anything. A pinch is judged against how that hand rests. Exploding needs both hands to move apart quickly, along the line between them. Dock controls grow in hands mode. |
| Pinching moves the pointer. This causes 30% of errors on moving selections and 82% on still ones. A fixed look-back in time can make it worse. | [Heisenberg effect, CHI 2020](https://www.uni-ulm.de/fileadmin/website_uni_ulm/iui.inst.100/institut/mitarbeiterbereiche/wolf/HeisenbergCHI20.pdf) | The index fingertip aims. The moment the fingers start to close, the pointer rides on the palm instead, and glides back to the fingertip when they open. |
| Jitter shows at low speed and lag at high speed. Filter hard when slow and lightly when fast. | [1€ filter](https://gery.casiez.net/1euro/) | 1€ filter on every landmark, tuned in that order, plus a small slack, so a hand held still leaves the pointer standing still. |
| A comparable webcam system ran detection at about 46 ms a frame and recommended a single sensitivity control. | [Touchless image access](https://arxiv.org/pdf/2604.24235) | Detection runs in a worker and always takes the newest frame. One speed slider, for turning and moving only. |
| Browser viewers such as Mechaverse and urdf-loaders cover formats. People ask for ready samples and multi-file folders. | [Mechaverse](https://awesome.ecosyste.ms/projects/github.com%2Fjurmy24%2Fmechaverse), [ROS forum](https://discourse.openrobotics.org/t/web-urdf-viewer-by-frontend-developer-seeking-robotics-feedback/52743) | Drop a whole folder or zip. Three samples open with one click. |

## Gestures

| Hands | Result |
|---|---|
| Point | The fingertip aims. The part or button under it lights up |
| Pinch and let go | Clicks it |
| The same twice on a part | Frames it. On empty space, frames everything |
| Hold a pinch and move | The dock's tool: turn, move, or pose a joint |
| Fist and move | Moves the model |
| Pinch with both hands, then pull or push | Zooms, and moves with the hands |
| Two open hands fling apart, or come together | Explodes, or rebuilds. Slow hands lead the parts, and they stay where the hands stop |

### What the first live test taught us

The first version of x40 pointed worse than the small experiment before it. Three ideas that sounded right were wrong:

- **The control area adapted.** It grew with the hand and slid along when the hand reached an edge, to save effort. But then the same place in the air no longer meant the same place on screen. After a trip to the edges the pointer was off by up to 840 pixels. It is now a fixed part of the picture.
- **The knuckles led the pointer.** Steadier on paper, but people look at their fingertip.
- **A small area covered the screen.** That magnified every tremble. The model shook 3 times as much as in the experiment, and turned more than twice as far.

Pinches were also seen where there were none, because the fingertips were compared mostly as the camera sees them, with one limit for every hand. The gap is now half picture and half depth. It is compared with how that hand rests, and a pinch ends as soon as the fingers part from their tightest point.

Hands are drawn over the model as see-through outlines, about a sixth of the window high, whatever the distance to the camera. Dots said too little, and life-size hands hid the model.

## Architecture

```
files (drop, picker, zip, sample) -> FileSet
FileSet -> formats/* -> RobotModel        one typed model, whatever the source
RobotModel -> scene/*                     three.js, draws only when something changed
mouse, keyboard, hands -> Viewer methods  hands reuse the same calls as the mouse
```

- **One internal model.** URDF, SDF and MJCF all parse to `RobotModel` (links, joints, issues, poses). A joint holds the child's rest transform plus an axis and an anchor point in the child's frame, which covers all three formats.
- **Hands are pure logic.** `gestures.ts` takes landmarks and a time, and returns events. It has no camera and no DOM, so it is tested with simulated hands.
- **It runs on your own computer.** There is no server behind it and no hosted copy. `npm start` serves the page to this machine only.
- **The app opens on a model**, the last one used or a sample, never on an empty screen.
- **MediaPipe is pinned to 0.10.35.** Versions from 1.x send usage metrics to Google. Video never leaves the computer.

Stack: TypeScript, Vite, three.js, Preact with signals. Preact because the panels are driven by state, and it adds about 10 KB.

## Out of scope

Physics, editing or saving robot files, running ROS, STEP files, phones as a main target.

## How it was checked

- Unit tests cover the parsers, the camera and the gestures.
- About 50 public robots (URDF, xacro, SDF, MuJoCo) were parsed, and eight of them opened in Chromium.
- Pointing, clicking, turning, zooming, exploding and rebuilding were run end to end in Chromium, with photos of a real hand animated on a simulated camera.
- One person has used an earlier version with a live camera. The changes that followed have not been tried live yet.
