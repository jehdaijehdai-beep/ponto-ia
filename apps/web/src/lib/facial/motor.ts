/**
 * Reconhecimento facial no navegador (biblioteca Human, licença MIT).
 * Tudo roda no aparelho: o vídeo não sai dele. Para o servidor vai só o vetor
 * do rosto (1024 números), que ele compara com o cadastrado.
 *
 * Só para uso no navegador (carregado sob demanda, ~2 MB + ~12 MB de modelos).
 */
import type { Config, GestureResult, Human } from "@vladmandic/human";

export type LeituraRosto = {
  /** Quantos rostos aparecem (o certo é 1). */
  rostos: number;
  /** O rosto está grande e centralizado o bastante para uma boa leitura. */
  enquadrado: boolean;
  /** Olhos fechados neste quadro (critério fixo da biblioteca; usado para não cadastrar de olho fechado). */
  olhosFechados: boolean;
  /** Abertura média dos olhos (altura ÷ largura; ~0,3 aberto); a prova de vida compara com a da própria pessoa. */
  abertura: number | null;
  vetor: number[] | null;
  /** 0..1: chance de ser um rosto real (não foto/tela), pelo modelo antispoof. */
  real: number | null;
  /** 0..1: chance de ser uma pessoa viva, pelo modelo liveness. */
  vida: number | null;
};

let motor: Promise<Human> | null = null;

/** Carrega a biblioteca e os modelos uma vez só (os próximos usos são imediatos). */
export function carregarMotor(): Promise<Human> {
  motor ??= (async () => {
    const { Human } = await import("@vladmandic/human");
    const human = new Human({
      modelBasePath: "/modelos-faciais/",
      backend: "webgl",
      debug: false,
      warmup: "none", // o aquecimento da biblioteca busca uma imagem "data:", que a CSP do site bloqueia
      cacheSensitivity: 0, // sempre analisa o quadro atual
      filter: { enabled: true, equalization: true }, // ajuda com pouca luz
      face: {
        enabled: true,
        detector: { rotation: false, maxDetected: 2, minConfidence: 0.5, skipFrames: 0, skipTime: 0, return: false },
        mesh: { enabled: true },
        iris: { enabled: true },
        description: { enabled: true, skipFrames: 0, skipTime: 0 },
        emotion: { enabled: false },
        antispoof: { enabled: true, skipFrames: 0, skipTime: 0 },
        liveness: { enabled: true, skipFrames: 0, skipTime: 0 },
        attention: { enabled: false },
      },
      body: { enabled: false },
      hand: { enabled: false },
      object: { enabled: false },
      segmentation: { enabled: false },
      gesture: { enabled: true },
    });
    await human.load();
    await aquecer(human);
    return human;
  })().catch((e) => {
    motor = null; // deixa tentar de novo
    throw e;
  });
  return motor;
}

/**
 * Prepara a placa de vídeo do aparelho: roda cada modelo uma vez com uma imagem vazia.
 * Sem isso, a primeira leitura de rosto em tablet fraco demora vários segundos (o aparelho
 * monta os cálculos na hora). O aquecimento da própria biblioteca não serve: usa uma imagem
 * "data:" que a CSP do site bloqueia.
 */
async function aquecer(human: Human) {
  const tf = human.tf as {
    zeros: (forma: number[], tipo?: string) => { dispose(): void };
    dispose: (t: unknown) => void;
  };
  for (const modelo of Object.values(human.models.models)) {
    if (!modelo) continue;
    try {
      const entrada = modelo.inputs?.[0];
      const forma = ((entrada?.shape as number[] | undefined) ?? [1, 64, 64, 3]).map((d: number, i: number) => (d === -1 || d == null ? (i === 0 ? 1 : 64) : d));
      const vazio = tf.zeros(forma, entrada?.dtype ?? "float32");
      const saida = modelo.execute(vazio as never);
      const saidas = Array.isArray(saida) ? saida : [saida];
      await Promise.all(saidas.map((t) => t.data())); // espera a placa de vídeo terminar
      tf.dispose(saidas);
      vazio.dispose();
    } catch {
      // Um modelo que não aquece só fica mais lento na primeira leitura.
    }
  }
}

// A biblioteca guarda as opções de cada leitura, então toda leitura diz o modo que quer.
const COMPLETA = { face: { description: { enabled: true }, antispoof: { enabled: true }, liveness: { enabled: true } } } as Partial<Config>;
const RAPIDA = { face: { description: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false } } } as Partial<Config>;

/**
 * Abertura dos olhos pelos pontos do rosto: altura do olho dividida pela largura (média dos dois olhos).
 * A largura não muda ao piscar, então a conta acompanha bem o fechar das pálpebras.
 */
function aberturaOlhos(mesh: ReadonlyArray<readonly (number | undefined)[]>): number | null {
  if (mesh.length <= 450) return null;
  const dist = (a: number, b: number) => {
    const [ax, ay] = mesh[a];
    const [bx, by] = mesh[b];
    if (ax == null || ay == null || bx == null || by == null) return null;
    return Math.hypot(ax - bx, ay - by);
  };
  const olho = (cima: number, baixo: number, canto1: number, canto2: number) => {
    const altura = dist(cima, baixo);
    const largura = dist(canto1, canto2);
    return altura != null && largura ? altura / largura : null;
  };
  const esq = olho(159, 145, 33, 133);
  const dir = olho(386, 374, 263, 362);
  if (esq === null || dir === null) return null;
  return (esq + dir) / 2;
}

/**
 * Analisa o quadro atual do vídeo.
 * `rapida`: só acha o rosto e os olhos (sem o vetor e sem os modelos de vida), para pegar a piscada
 * em aparelhos lentos, com mais quadros por segundo.
 */
export async function lerRosto(human: Human, video: HTMLVideoElement, rapida = false): Promise<LeituraRosto> {
  const r = await human.detect(video, rapida ? RAPIDA : COMPLETA);
  const rosto = r.face[0];
  if (!rosto) return { rostos: 0, enquadrado: false, olhosFechados: false, abertura: null, vetor: null, real: null, vida: null };
  const [, , larg, alt] = rosto.boxRaw;
  const [x, y] = rosto.boxRaw;
  const cx = x + larg / 2;
  const cy = y + alt / 2;
  const enquadrado = larg >= 0.22 && alt >= 0.22 && Math.abs(cx - 0.5) < 0.2 && Math.abs(cy - 0.5) < 0.25 && rosto.faceScore >= 0.6;
  const piscadas = r.gesture.filter((g: GestureResult) => "face" in g && g.face === rosto.id && g.gesture.startsWith("blink")).length;
  return {
    rostos: r.face.length,
    enquadrado,
    olhosFechados: piscadas >= 2, // os dois olhos fechados
    abertura: aberturaOlhos(rosto.mesh),
    vetor: rosto.embedding?.length === 1024 ? Array.from(rosto.embedding) : null,
    real: rosto.real ?? null,
    vida: rosto.live ?? null,
  };
}

/** Média de vários vetores do mesmo rosto (leitura mais estável para o cadastro). */
export function mediaVetores(vetores: number[][]): number[] {
  const n = vetores.length;
  return vetores[0].map((_, i) => vetores.reduce((s, v) => s + v[i], 0) / n);
}

/** Mesma conta do banco (private.similaridade_facial): 0..1, a partir de 0,6 tratamos como a mesma pessoa (private.limite_facial). */
export function similaridade(a: number[], b: number[]): number {
  let soma = 0;
  for (let i = 0; i < a.length; i++) soma += (a[i] - b[i]) ** 2;
  const dist = Math.round(100 * 25 * soma) / 100;
  if (dist === 0) return 1;
  return Math.round(100 * Math.max(Math.min((1 - Math.sqrt(dist) / 100 - 0.2) / 0.6, 1), 0)) / 100;
}
