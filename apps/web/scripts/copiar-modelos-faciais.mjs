// Copia os modelos de reconhecimento facial da biblioteca para public/ (servidos pelo próprio site,
// sem CDN de terceiros: o rosto nunca sai do tablet, e os modelos não dependem de outro servidor).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
// O pacote não exporta package.json: parte do arquivo principal (dist/) e sobe uma pasta.
const origem = path.join(path.dirname(require.resolve("@vladmandic/human")), "..", "models");
const destino = path.join(import.meta.dirname, "..", "public", "modelos-faciais");
mkdirSync(destino, { recursive: true });
for (const nome of ["blazeface", "facemesh", "iris", "faceres", "antispoof", "liveness"]) {
  for (const ext of ["json", "bin"]) copyFileSync(path.join(origem, `${nome}.${ext}`), path.join(destino, `${nome}.${ext}`));
}
console.log("Modelos faciais copiados para public/modelos-faciais");
