export type WidgetVendor = 'vapi' | 'retell' | 'elevenlabs' | 'intercom' | 'drift' | 'unknown';

export interface Fingerprint {
  vendor: Exclude<WidgetVendor, 'unknown'>;
  patterns: RegExp[];
}

export const FINGERPRINTS: Fingerprint[] = [
  { vendor: 'vapi', patterns: [/cdn\.vapi\.ai/i, /@vapi-ai/i, /data-vapi/i, /window\.Vapi/i] },
  { vendor: 'retell', patterns: [/retellai\.com/i, /retell-client/i, /data-retell/i] },
  { vendor: 'elevenlabs', patterns: [/elevenlabs\.io/i, /elevenlabs-convai/i, /data-convai/i] },
  { vendor: 'intercom', patterns: [/widget\.intercom\.io/i, /intercom-launcher/i, /data-intercom/i] },
  { vendor: 'drift', patterns: [/js\.driftt\.com/i, /drift-widget/i, /data-drift/i] },
];

export function vendorFromHtml(html: string): WidgetVendor {
  for (const fp of FINGERPRINTS) {
    if (fp.patterns.some((p) => p.test(html))) return fp.vendor;
  }
  return 'unknown';
}
