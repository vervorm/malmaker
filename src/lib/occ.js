import opencascade from 'replicad-opencascadejs';
import wasmUrl from 'replicad-opencascadejs/wasm?url';
import { setOC } from 'replicad';

let ready = null;
export function initOC() {
  if (ready) return ready;
  ready = (async () => {
    let opts;
    if (wasmUrl.startsWith('data:')) {
      // enkel-bestandversie: de WASM zit als base64 in de HTML
      const b64 = wasmUrl.slice(wasmUrl.indexOf(',') + 1);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      opts = {
        wasmBinary: bytes,
        instantiateWasm(imports, done) {
          WebAssembly.instantiate(bytes, imports).then((r) => done(r.instance));
          return {};
        },
      };
    } else {
      opts = { locateFile: () => wasmUrl };
    }
    const OC = await opencascade(opts);
    setOC(OC);
    return OC;
  })();
  return ready;
}
