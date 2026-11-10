import { vendorFromHtml, type WidgetVendor } from './fingerprints.js';

export type DiscoverMethod = 'fingerprint' | 'a11y' | 'vision-stub';

export interface WidgetHint {
  vendor: WidgetVendor;
  method: DiscoverMethod;
  selector?: string;
  name?: string;
  frame?: string;
}

/** Accessible names that usually open a voice or chat widget. */
export const A11Y_NAME = /talk to|start call|start voice|voice chat|call us|speak to|chat with|call agent|start conversation|open messenger|start chat/i;

export interface DomNodeHint {
  name: string;
  selector?: string;
  frame?: string;
  tag?: string;
}

/**
 * Fingerprint the page HTML first, then score a11y names (including iframe
 * documents if provided). Vision is an explicit stub and never calls a model.
 */
export function discoverWidget(
  html: string,
  nodes: DomNodeHint[],
  opts: { allowVision?: boolean } = {},
): WidgetHint {
  const vendor = vendorFromHtml(html);
  if (vendor !== 'unknown') {
    const match = pickA11y(nodes);
    return { vendor, method: 'fingerprint', selector: match?.selector, name: match?.name, frame: match?.frame };
  }
  const match = pickA11y(nodes);
  if (match) {
    return { vendor: 'unknown', method: 'a11y', selector: match.selector, name: match.name, frame: match.frame };
  }
  if (opts.allowVision) {
    return { vendor: 'unknown', method: 'vision-stub' };
  }
  return { vendor: 'unknown', method: 'a11y' };
}

function pickA11y(nodes: DomNodeHint[]): DomNodeHint | undefined {
  return nodes.find((n) => A11Y_NAME.test(n.name));
}

/** Cached per-origin+path. Never hits the network. */
const cache = new Map<string, WidgetHint>();

export function cacheKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

export function remember(url: string, hint: WidgetHint): WidgetHint {
  cache.set(cacheKey(url), hint);
  return hint;
}

export function recall(url: string): WidgetHint | undefined {
  return cache.get(cacheKey(url));
}

export function clearCache(): void {
  cache.clear();
}
