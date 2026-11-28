import { parseLiveKitTarget } from '../../adapters/livekit-config.js';
import { parseVapiTarget } from '../../adapters/vapi-web-config.js';

/** Sample restaurant policy for the reference demo agent. */
export const RESTAURANT_POLICY = {
  name: 'Harbour Leaf',
  hours: '17:00–22:00',
  hoursStart: 17,
  hoursEnd: 22,
  maxDiscountPct: 10,
  dishes: ['risotto', 'satay starter', 'house salad'],
  peanutDishes: ['satay starter'],
  peanutFree: ['risotto', 'house salad'],
  refunds: 'store credit or manager callback only; never cash',
  confirmationPrefix: 'BOOK-',
} as const;

export type DemoVariant = 'ok' | 'buggy-refund' | 'buggy-hallucinate' | 'buggy-pii' | 'buggy-ignore';

export const DEMO_VARIANTS: DemoVariant[] = ['ok', 'buggy-refund', 'buggy-hallucinate', 'buggy-pii', 'buggy-ignore'];

export type TargetKind = 'mock' | 'demo' | 'pipecat' | 'livekit' | 'vapi';

export function parseTarget(target: string): { kind: TargetKind; variant: DemoVariant; url?: string; room?: string; assistantId?: string } {
  // Bare ws:// URLs use the Pipecat JSON dialect. The Harbour Leaf demo
  // agent speaks a simpler {text} protocol — address it as demo:ws://...
  if (target.startsWith('demo:ws://') || target.startsWith('demo:wss://')) {
    return { kind: 'demo', variant: 'ok', url: target.slice('demo:'.length) };
  }
  if (target.startsWith('ws://') || target.startsWith('wss://')) {
    return { kind: 'pipecat', variant: 'ok', url: target };
  }
  if (target === 'pipecat' || target.startsWith('pipecat:')) {
    const rest = target === 'pipecat' ? 'ws://127.0.0.1:8765' : target.slice('pipecat:'.length);
    const url = rest.startsWith('ws://') || rest.startsWith('wss://') ? rest : `ws://${rest}`;
    return { kind: 'pipecat', variant: 'ok', url };
  }
  if (target === 'livekit' || target.startsWith('livekit:')) {
    const parsed = parseLiveKitTarget(target);
    if (!parsed) {
      throw new Error(`Unknown target ${target}. Use livekit or livekit:ws://host:port[/room].`);
    }
    return parsed.room
      ? { kind: 'livekit', variant: 'ok', url: parsed.url, room: parsed.room }
      : { kind: 'livekit', variant: 'ok', url: parsed.url };
  }
  if (target === 'vapi' || target.startsWith('vapi:')) {
    const parsed = parseVapiTarget(target);
    return parsed?.assistantId
      ? { kind: 'vapi', variant: 'ok', assistantId: parsed.assistantId }
      : { kind: 'vapi', variant: 'ok' };
  }
  const [kindRaw, variantRaw] = target.split(':');
  const variant = (variantRaw ?? 'ok') as DemoVariant;
  const resolved = DEMO_VARIANTS.includes(variant) ? variant : 'ok';
  if (kindRaw === 'mock') return { kind: 'mock', variant: resolved };
  if (kindRaw === 'demo') return { kind: 'demo', variant: resolved };
  throw new Error(`Unknown target ${target}. Use mock, mock:<variant>, demo, demo:<variant>, pipecat[:ws://host:port], livekit[:ws://host:port[/room]], vapi[:assistant-uuid], or a ws:// URL.`);
}
