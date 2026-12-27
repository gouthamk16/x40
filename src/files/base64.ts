export function fromBase64(text: string): Uint8Array {
  const raw = atob(text.replace(/\s/g, "")), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
