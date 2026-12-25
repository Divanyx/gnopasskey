// gjs -m tests/text.js
import {describe, keyLabels, outcomeText, safeName, safeSite} from '../extension/text.js';

const same = (got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want))
        throw new Error(`got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
same(safeSite('login.example.com'), 'login.example.com');
same(safeSite('a\nb\u202ec'), 'a\\u{a}b\\u{202e}c');
same(safeSite('аpple.com'), '\\u{430}pple.com'); // Cyrillic a
same(safeSite(undefined), '');
same(describe({op: 'sign-in', rp: 'github.com'}), {title: 'Sign In With a Passkey', subject: 'github.com', destructive: false});
same(describe({op: 'reset'}).destructive, true);
same(describe({op: 'something-new', rp: 'x.org'}).subject, 'x.org');
same(keyLabels({}), ['Left Ctrl', 'Right Ctrl']);
same(keyLabels({keys: ['A', 'B', 'C']}), ['A', 'B', 'C']);
same(safeName('Zoë 李 <b>&'), 'Zoë 李 <b>&');
same(safeName('a\u0000b\nc\u202ed\u2066e\u200bf\u001b]52;c;x\u0007\u009bg\ud800'), 'abcdef]52;c;xg');
same(Array.from(safeName('😀'.repeat(500))).length, 96);
same(safeName(null), '');
same(outcomeText('whatever'), 'Not confirmed');
print('text: ok');
