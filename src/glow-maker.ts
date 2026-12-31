import type { GlowRequest } from './glow-worker.ts';
import type { Visible } from './glow.ts';
import type { StarStore } from './loader.ts';
import type { Vec3 } from './observer.ts';
import type { Sky } from './sky.ts';

/** The stars drawn here that came from the numbered blocks, whose light is also in the boxes. */
export function visibleIn(sky: Sky): Visible {
  const rows: [number, number][] = [];
  for (let k = 0; k < sky.count; k++) {
    const { id } = sky.sources[sky.source[k]];
    if (id !== 'named' && id !== 'bright/all') rows.push([sky.source[k], sky.row[k]]);
  }
  const pick = (field: keyof Visible) => Float32Array.from(rows, ([s, i]) => sky.sources[s][field][i]);
  return { x: pick('x'), y: pick('y'), z: pick('z'), absMag: pick('absMag'), colourIndex: pick('colourIndex') };
}

/** Works out glows in the background. Only the latest place matters, so asking again drops the one before. */
export class GlowMaker {
  private readonly store: StarStore;
  private worker: Worker | null = null;
  private busy = false;
  private latest = 0;

  constructor(store: StarStore) {
    this.store = store;
  }

  /** Calls back with the glow, or with null if it could not be made. Never calls back for a place already left. */
  ask(place: Vec3, sky: Sky, done: (map: Float32Array | null) => void): void {
    const turn = ++this.latest;
    if (this.busy) this.stop();
    this.busy = true;
    const finish = (map: Float32Array | null) => {
      if (turn !== this.latest) return;
      this.busy = false;
      if (!map) this.stop();
      done(map);
    };
    this.store.glowFile().then((boxes) => {
      if (turn !== this.latest) return;
      const worker = (this.worker ??= this.start(boxes));
      worker.onmessage = ({ data }: MessageEvent<Float32Array>) => finish(data);
      worker.onerror = (e) => {
        console.error(e.message);
        finish(null);
      };
      worker.postMessage({ kind: 'work', place, visible: visibleIn(sky) } satisfies GlowRequest);
    }).catch((error) => {
      console.error(error);
      finish(null);
    });
  }

  /** Drops whatever is being worked on, because the place has a glow of its own. */
  forget(): void {
    this.latest++;
    if (this.busy) this.stop();
  }

  private start(boxes: ArrayBuffer): Worker {
    const worker = new Worker(new URL('./glow-worker.ts', import.meta.url), { type: 'module' });
    // Names are of no use here, and copying them is slow.
    const singles = this.store.everywhere.map((set) => ({ ...set, names: undefined }));
    worker.postMessage({ kind: 'start', boxes, dust: this.store.dust, singles } satisfies GlowRequest);
    return worker;
  }

  private stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.busy = false;
  }
}
