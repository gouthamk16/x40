import addresses from "virtual:sample-packs";
import index from "../../samples/index.json";
import { fromBase64 } from "./base64";
import type { FileSet } from "./fileset";
import { fromZip } from "./intake";

export interface Sample { id: string; name: string; about: string; entry: string }

export const SAMPLES: Sample[] = index;

export async function loadSample(sample: Sample): Promise<FileSet> {
  const response = await fetch(new URL(addresses[sample.id]!, location.href));
  if (!response.ok) throw new Error(`The sample could not be downloaded (${response.status}).`);
  return fromZip(sample.name, fromBase64(await response.text()));
}
