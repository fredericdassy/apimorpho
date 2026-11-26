// ApiMorpho mobile — réseau de détection des points, dans un fil à part (l'écran reste fluide).
// Messages reçus : {type:"init", ort, modeles}  puis  {type:"inferer", id, x: Float32Array 1·1·352·512}
// Messages envoyés : {type:"progression", recu, total} · {type:"pret"} ·
//                    {type:"resultat", id, y: Float32Array 19·352·512} · {type:"erreur", id?, message}
let session = null, entree = null, sortie = null;

const B64 = new Uint8Array(256).fill(255);
"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".split("").forEach((c, i) => { B64[c.charCodeAt(0)] = i; });
/** Décode du base64 (octets ASCII, sans retour à la ligne) en octets. */
function decoderBase64(s) {
  let n = s.length;
  while (n && (s[n - 1] === 61 || s[n - 1] <= 32)) n--;            // "=" final et fin de ligne
  const out = new Uint8Array(Math.floor(n * 3 / 4));
  let o = 0, i = 0;
  for (; i + 4 <= n; i += 4) {
    const a = B64[s[i]], b = B64[s[i + 1]], c = B64[s[i + 2]], d = B64[s[i + 3]];
    if ((a | b | c | d) > 63) throw new Error("modèle abîmé (caractère inattendu)");
    out[o++] = (a << 2) | (b >> 4); out[o++] = ((b & 15) << 4) | (c >> 2); out[o++] = ((c & 3) << 6) | d;
  }
  const r = n - i;
  if (r >= 2) {
    const a = B64[s[i]], b = B64[s[i + 1]];
    out[o++] = (a << 2) | (b >> 4);
    if (r === 3) out[o++] = ((b & 15) << 4) | (B64[s[i + 2]] >> 2);
  }
  return out.subarray(0, o);
}

/** Télécharge le modèle d'après modele.json : un ou plusieurs morceaux, bruts ou en base64. */
async function chargerModele(base) {
  const r0 = await fetch(base + "modele.json");
  if (!r0.ok) throw new Error(`modele.json introuvable (${r0.status})`);
  const desc = await r0.json(), b64 = desc.encodage === "base64";
  const prevu = b64 ? Math.ceil(desc.taille / 3) * 4 : desc.taille;
  const morceaux = [];
  let recu = 0;
  for (const nom of desc.fichiers) {
    const r = await fetch(base + nom);
    if (!r.ok) throw new Error(`${nom} introuvable (${r.status})`);
    if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); morceaux.push(b); recu += b.length; continue; }
    const lecteur = r.body.getReader();
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value); recu += value.length;
      postMessage({ type: "progression", recu, total: Math.max(prevu, recu) });
    }
  }
  let tout = new Uint8Array(recu), p = 0;
  for (const m of morceaux) { tout.set(m, p); p += m.length; }
  morceaux.length = 0;
  if (b64) tout = decoderBase64(tout);
  if (tout.length !== desc.taille) throw new Error("modèle incomplet, rechargez la page");
  return tout;
}

async function initialiser({ ort: baseOrt, modeles }) {
  try { importScripts(baseOrt + "ort.wasm.min.js"); } catch { throw new Error("moteur ONNX Runtime absent de cette version"); }
  const ort = self.ort;
  ort.env.wasm.numThreads = 1;                 // pas de SharedArrayBuffer dans une page intégrée
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { mjs: baseOrt + "ort-wasm-simd-threaded.mjs", wasm: baseOrt + "ort-wasm-simd-threaded.wasm" };
  const octets = await chargerModele(modeles);
  session = await ort.InferenceSession.create(octets, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  [entree] = session.inputNames; [sortie] = session.outputNames;
  postMessage({ type: "pret" });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "init") await initialiser(data);
    else if (data.type === "inferer") {
      const t = new self.ort.Tensor("float32", data.x, [1, 1, 352, 512]);
      const res = await session.run({ [entree]: t });
      const y = res[sortie].data;
      postMessage({ type: "resultat", id: data.id, y }, [y.buffer]);
    }
  } catch (e) {
    postMessage({ type: "erreur", id: data.id, message: String((e && e.message) || e) });
  }
};
