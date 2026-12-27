import type { Viewer } from "../scene/viewer";

interface Downloads { save(file: { filename: string; data: Blob }): Promise<unknown> }
declare global { interface Window { claude?: { use(name: "downloads"): Promise<Downloads | null> } } }

/** Inside a claude.ai page the browser's own download is blocked, so the page's host saves it instead. */
export async function savePicture(viewer: Viewer, name: string): Promise<void> {
  const data = await viewer.snapshot(getComputedStyle(document.body).backgroundColor);
  const filename = `${name.replace(/[^\w-]+/g, "-")}.png`;
  const host = await window.claude?.use("downloads");
  if (host) { await host.save({ filename, data }); return; }
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(data), download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
