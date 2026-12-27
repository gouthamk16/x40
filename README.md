# x40

Look at robots and 3D models with your bare hands. x40 opens on your own computer, in your browser, and tracks your hands through the webcam. Everything also works with a mouse, a trackpad or the keyboard.

![An exploded drone in x40, with one part selected](docs/screenshot.webp)

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
git clone https://github.com/gouthamk16/x40.git
cd x40
npm install
npm start
```

x40 opens at `http://localhost:5173`. On Windows you can double-click `start.cmd` instead, which does the last two steps. Press **Use my hands** and allow the camera.

Nothing is uploaded. Your models and the camera picture stay on your computer, and after `npm install` it works offline.

## With your hands

| Do this | It does this |
|---|---|
| Point with your index finger | Lights up the part or button under your fingertip |
| Keep pointing at it | A small circle fills around your fingertip. When it is full, the part is selected or the button is pressed |
| Hold a pinch and move | Turns the model, or moves it, or bends a joint, whichever tool is chosen at the bottom |
| Make a fist and move | Moves the model |
| Pinch with both hands and pull apart | Zooms in. Push together to zoom out |
| Fling two open hands apart | Explodes the model. Bring them together to rebuild it. Move slowly to stop anywhere between |

The same list stays on screen while you use your hands, and lights up what you are doing. Your hands are drawn over the model, with a ring on the exact spot you point at. There is nothing to adjust.

## With a mouse

Drag turns, right-drag moves, the wheel zooms, a click selects and a double click zooms to a part.

Keys: `T` turn, `M` move, `G` pose, `D` measure, `E` explode, `V` next style, `F` zoom to the selection, `R` reset, `P` parts, `J` joints, `/` find a part, `I` isolate, `H` hide, `C` collision shapes, `1` to `7` views, `\` hide the controls, `Esc` step back.

**View** at the bottom changes the style: standard, realistic, edges, wireframe or X-ray.

## What it opens

- Robots: URDF, xacro, SRDF (with its URDF), SDF and MuJoCo XML.
- Meshes: STL, OBJ, DAE, glTF, PLY, 3MF, FBX and USD, alone or as part of a robot.

Drop the robot's whole folder or a zip, so that its meshes come along. STEP and other CAD files need exporting to one of these first.

## Work on it

`npm run dev` starts it without opening a browser, `npm test` runs the tests, and `npm run build` makes a static copy in `dist/`. The design and the research behind it are in [docs/design.md](docs/design.md).

```
samples       three models to start with, packed by tools/sample-packs.ts
src/files     what the user opened, looked up the way robot formats refer to it
src/formats   every format becomes one RobotModel
src/scene     drawing with three.js. viewer.ts is the only door in
src/input     mouse, keyboard and hands. All of them call the same viewer methods
src/ui        panels and controls
```

MediaPipe stays at 0.10.35 because later versions send usage statistics to Google.

## Licence

x40 is under the [MIT licence](LICENSE). The sample robots and the hand networks have their own: see [samples/NOTICE.md](samples/NOTICE.md) and [the networks' notice](src/input/hands/network/NOTICE.txt).
