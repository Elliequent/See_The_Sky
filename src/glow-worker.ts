import type { StarSet } from './catalogue.ts';
import type { Dust } from './dust.ts';
import { decodeBoxes, glowMap } from './glow.ts';
import type { Boxes, Visible } from './glow.ts';
import type { Vec3 } from './observer.ts';

/** First what every place needs, then one place at a time. */
export type GlowRequest =
  | { kind: 'start'; boxes: ArrayBuffer; dust: Dust; singles: StarSet[] }
  | { kind: 'work'; place: Vec3; visible: Visible };

let ready: { boxes: Boxes; dust: Dust; singles: StarSet[] } | null = null;

addEventListener('message', ({ data }: MessageEvent<GlowRequest>) => {
  if (data.kind === 'start') {
    ready = { ...data, boxes: decodeBoxes(data.boxes) };
    return;
  }
  if (!ready) throw new Error('The glow was asked for before its data arrived');
  const map = glowMap(ready.boxes, ready.dust, ready.singles, data.visible, data.place);
  postMessage(map, { transfer: [map.buffer] });
});
