// Pure functions, shared with the tests.

// Site names come from whoever talks to the virtual key, so anything outside
// printable ASCII (line breaks, direction overrides, look-alike letters) is
// shown as an escape. Browsers send international names as punycode anyway.
export function safeSite(value) {
    return Array.from(String(value ?? '')).map(c => {
        const n = c.codePointAt(0);
        return n >= 0x21 && n <= 0x7e ? c : `\\u{${n.toString(16)}}`;
    }).join('');
}

// Account names may be in any script, so only what can disturb the layout is
// removed: control and format characters (line breaks, direction overrides,
// zero-width) and unpaired surrogates. Length is bounded.
export function safeName(value, max = 96) {
    const chars = Array.from(String(value ?? '').replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, ''));
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
}

export function describe(prompt) {
    const site = safeSite(prompt?.rp);
    const texts = {
        'sign-in': ['Sign In With a Passkey', site],
        'register': ['Create a Passkey', site],
        'unlock': ['Use a Passkey', site],
        'exclude': ['Passkey Already Registered', site],
        'manage': ['Manage Passkeys', 'Gnopasskey'],
        'select': ['Use This Computer’s Passkeys', site],
        'set-pin': ['Set the Passkey PIN', ''],
        'change-pin': ['Change the Passkey PIN', ''],
        'reset': ['Erase All Passkeys?', 'Every passkey on this computer will be lost'],
    };
    const [title, subject] = texts[prompt?.op] ?? ['Confirm Passkey Request', site];
    return {title, subject, destructive: prompt?.op === 'reset'};
}

export function outcomeText(result) {
    return {
        'confirmed': 'Confirmed',
        'timeout': 'Timed out. Nothing was approved.',
        'denied': 'Cancelled',
        'cancelled': 'Cancelled by the browser',
        'no-keyboard': 'No physical keyboard found',
    }[result] ?? 'Not confirmed';
}

export function keyLabels(prompt) {
    const keys = Array.isArray(prompt?.keys) ? prompt.keys.slice(0, 4).map(k => safeName(k, 24)) : [];
    return keys.length ? keys : ['Left Ctrl', 'Right Ctrl'];
}
