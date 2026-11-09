import type { AgentTarget } from '../providers/types.js';

export function createMockAgentTarget(address = '+10000000000'): AgentTarget {
  return {
    name: 'mock-agent',
    kind: 'mock',
    address,
    metadata: { note: 'Local fake target for Week-1 e2e' },
  };
}

export function createPhoneAgentTarget(to: string, name = 'phone-agent'): AgentTarget {
  return {
    name,
    kind: 'phone',
    address: to,
  };
}
