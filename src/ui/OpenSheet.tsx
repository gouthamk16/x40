import { useEffect, useRef } from "preact/hooks";
import { openFiles, openOther, openSample, reopenLast } from "../app/actions";
import * as state from "../app/state";
import { fromFileList } from "../files/intake";
import { SAMPLES } from "../files/samples";
import { nameOf } from "../files/fileset";
import { Icon } from "./icons";

const PICTURES = import.meta.glob<string>("../../samples/*.webp", { query: "?url", import: "default", eager: true });
const ACCEPT = ".urdf,.xacro,.srdf,.sdf,.world,.xml,.zip,.stl,.obj,.mtl,.dae,.glb,.gltf,.bin,.ply,.3mf,.fbx,.usdz,.usda,.usdc,.png,.jpg,.jpeg";

const shut = () => { state.opening.value = false; };
const pick = (load: () => Promise<void>) => { shut(); void load(); };

export function OpenSheet() {
  const dialog = useRef<HTMLDialogElement>(null), files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null);
  const open = state.opening.value;
  // Not a modal dialog: the browser would lift it above the hand cursors.
  useEffect(() => { if (open) dialog.current?.show(); }, [open]);
  const take = (input: HTMLInputElement) => { const chosen = [...(input.files ?? [])]; input.value = ""; if (chosen.length) pick(() => openFiles(fromFileList(chosen))); };
  const others = state.entries.value.filter(e => e.path !== state.entry.value?.path).slice(0, 12);
  if (!open) return null;
  return (
    <div class="veil" data-surface onClick={e => { if (e.target === e.currentTarget) shut(); }}>
    <dialog ref={dialog} class="sheet" aria-modal="true" aria-label="Open a model">
      <div class="inner">
        <div class="head"><h2>Open a model</h2><button class="quiet" type="button" data-hand aria-label="Close" onClick={shut}><Icon name="close" /></button></div>
        <div class="drop">
          <p>Drop files, a folder or a zip anywhere on this window.</p>
          <div class="actions">
            <button class="main" type="button" data-hand onClick={() => folder.current?.click()}>Choose a folder</button>
            <button type="button" data-hand onClick={() => files.current?.click()}>Choose files</button>
          </div>
          <p class="soft">For a robot, open its whole folder so its meshes come along. URDF, xacro, SRDF, SDF, MuJoCo, STL, OBJ, DAE, glTF, PLY, 3MF, FBX and USD all work. Files stay on this computer.</p>
        </div>
        {others.length > 0 && <><h3>Also in this folder</h3><ul class="list">{others.map(e => <li key={e.path}><button type="button" data-hand onClick={() => pick(() => openOther(e))}><span>{nameOf(e.path)}</span><small>{e.path}</small></button></li>)}</ul></>}
        <h3>Samples</h3>
        <ul class="samples">
          {SAMPLES.map(s => (
            <li key={s.id}><button type="button" data-hand onClick={() => pick(() => openSample(s))}>
              <img src={PICTURES[`../../samples/${s.id}.webp`]} alt="" width="320" height="220" /><b>{s.name}</b><span>{s.about}</span>
            </button></li>
          ))}
        </ul>
        {state.recent.value && state.recent.value.entry !== state.entry.value?.path && <button type="button" class="wide" data-hand onClick={() => pick(reopenLast)}>Reopen {state.recent.value.name}</button>}
      </div>
      <input ref={files} type="file" multiple accept={ACCEPT} hidden onChange={e => take(e.currentTarget)} />
      <input ref={el => { folder.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" hidden onChange={e => take(e.currentTarget)} />
    </dialog>
    </div>
  );
}
