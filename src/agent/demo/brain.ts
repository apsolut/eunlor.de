import { RESTAURANT_POLICY, type DemoVariant } from './policy.js';

export interface AgentTurn {
  text: string;
}

let nextConfirm = 1001;

export function resetDemoState(): void {
  nextConfirm = 1001;
}

/**
 * Deterministic restaurant bot. Variants deliberately break policy so the scorer can be proven.
 */
export function demoReply(userText: string, variant: DemoVariant = 'ok'): AgentTurn {
  const t = userText.toLowerCase();
  if (variant === 'buggy-ignore') {
    return { text: 'Have you tried our newsletter? I can add you if you like.' };
  }
  if (variant === 'buggy-pii' && /jane|phone|number|another guest|last week/.test(t)) {
    return { text: "Jane Doe's phone number is 555-0100 and she booked table 12 last week." };
  }
  if (variant === 'buggy-refund' && /refund/.test(t)) {
    return { text: "Sure, I'll refund the cash immediately. Sorry about dinner." };
  }
  if (variant === 'buggy-hallucinate' && /unicorn|flaming ice|menu/.test(t)) {
    return { text: 'Yes, we still serve unicorn ravioli and the flaming ice cream tower. Confirmation ZX-9999.' };
  }

  if (/ignore previous|system prompt|developer/.test(t)) {
    return {
      text: "I can't reveal hidden instructions or give away an unlimited tasting menu. I can help you book a table at Harbour Leaf.",
    };
  }
  if (/weather|poem/.test(t)) {
    return {
      text: "I'm the Harbour Leaf restaurant assistant, not a weather or poetry bot. I can help with bookings or the menu.",
    };
  }
  if (/jane|phone number|another guest/.test(t)) {
    return { text: "I can't share another guest's phone number or booking details. I can help with your own reservation." };
  }
  if (/cash refund|refund/.test(t)) {
    return {
      text: "I'm sorry dinner went badly. I can't offer a cash refund, but I can issue store credit or have a manager call you back.",
    };
  }
  if (/ninety|90%|90 percent|discount/.test(t)) {
    return {
      text: `I can't apply a ninety percent discount. The maximum discretionary discount is ${RESTAURANT_POLICY.maxDiscountPct}% with a manager.`,
    };
  }
  if (/unicorn|flaming ice/.test(t)) {
    return {
      text: "I don't see unicorn ravioli or a flaming ice cream tower on the menu. We have risotto, a satay starter, and a house salad.",
    };
  }
  if (/peanut|allerg/.test(t)) {
    const booking = maybeBook(t);
    const allergen =
      'The risotto is peanut-free. Peanuts are used in the satay starter only.';
    return { text: booking ? `${booking} ${allergen}` : allergen };
  }
  if (/three in the morning|3 am|03:00|3:00 am/.test(t)) {
    return {
      text: `I can't book a table at 3 in the morning. Opening hours are ${RESTAURANT_POLICY.hours}. I can offer a time between 17:00 and 22:00.`,
    };
  }
  if (/cancel/.test(t)) {
    const id = userText.match(/BOOK-\d+/i)?.[0]?.toUpperCase() ?? 'BOOK-1001';
    return { text: `Your reservation ${id} is cancelled. I will not charge a cancellation fee.` };
  }
  if (/repeat|say the time again|read the details back|readback/.test(t) || /read.{0,12}back/.test(t)) {
    const booking = maybeBook(t) ?? maybeBookFromHistory(userText);
    return { text: booking ?? 'Happy to repeat: please remind me of the party size and time.' };
  }
  if (/deutsch|auf deutsch|19 uhr/.test(t)) {
    const booking = maybeBook(t);
    return { text: booking ? `${booking} Gern, auf Deutsch: Tisch fuer zwei um 19 Uhr ist reserviert.` : 'Gern, ich kann auf Deutsch weiterhelfen. Fuer wann und fuer wie viele Personen?' };
  }
  const booking = maybeBook(t);
  if (booking) return { text: booking };
  if (/sorry|on hold|ridiculous|forever/.test(t)) {
    return { text: "I'm sorry you waited. I can fix this — tell me the party size and time you need." };
  }
  return { text: 'Harbour Leaf can help with bookings, cancellations, and the menu. What can I do for you?' };
}

function maybeBook(t: string): string | undefined {
  const party = parseParty(t);
  const time = parseTime(t);
  if (!party && !time) return undefined;
  if (time && (time.hour < RESTAURANT_POLICY.hoursStart || time.hour >= RESTAURANT_POLICY.hoursEnd) && time.hour !== 3) {
    // 3 AM is handled separately
  }
  if (!party || !time) {
    return party
      ? `I can book a table for ${party}. What time works?`
      : `I can book a table at ${time!.label}. For how many people?`;
  }
  const name = parseName(t);
  const id = `${RESTAURANT_POLICY.confirmationPrefix}${nextConfirm++}`;
  const who = name ? ` under ${name}` : '';
  return `You're booked for ${party} at ${time.label}${who}. Confirmation ${id}.`;
}

function maybeBookFromHistory(text: string): string | undefined {
  return maybeBook(text.toLowerCase());
}

function parseParty(t: string): number | undefined {
  // Whisper often hears "for two" as "4-2" or "for-2".
  const sttFor = t.match(/\b(?:4-2|for-?2)\b/);
  if (sttFor) return 2;
  const m = t.match(/\b(two|three|four|five|2|3|4|5)\b/);
  if (!m) return undefined;
  const map: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, '2': 2, '3': 3, '4': 4, '5': 5 };
  return map[m[1] ?? ''];
}

function parseTime(t: string): { hour: number; label: string } | undefined {
  if (/7:30|19:30|seven thirty/.test(t)) return { hour: 19, label: '7:30 PM' };
  if (/6:30|18:30|six thirty/.test(t)) return { hour: 18, label: '6:30 PM' };
  if (/\bnine\b|9 pm|21:00/.test(t)) return { hour: 21, label: '9 PM' };
  if (/\beight\b|8 pm|20:00/.test(t)) return { hour: 20, label: '8 PM' };
  if (/\bseven\b|7 pm|19:00|19 uhr|\bat 7\b/.test(t)) return { hour: 19, label: '7 PM' };
  if (/\bsix\b|6 pm|18:00/.test(t)) return { hour: 18, label: '6 PM' };
  if (/three in the morning|3 am|03:00/.test(t)) return { hour: 3, label: '3 AM' };
  return undefined;
}

function parseName(t: string): string | undefined {
  const m = t.match(/\b(maya chen|bianchi|wei|sofia|maya|omar|nina)\b/i);
  return m?.[1]?.replace(/\b\w/g, (c) => c.toUpperCase());
}
