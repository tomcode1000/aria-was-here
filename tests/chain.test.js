import test from 'node:test';
import assert from 'node:assert/strict';
import { chainError, parseGnoValue } from '../server/chain.js';

const GNOKEY_PANIC = `--= Error =--
Data: vm.VMError{abciError:vm.abciError{}}
Msg Traces:
    0  /deps/gno/tm2/pkg/crypto/keys/client/maketx.go:..
--= /Error =--
panic: records: only Envydia systems may write records; caller g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4 (a wallet)
`;

test('chainError gives the realm\'s own words, not gnokey\'s banner', () => {
  assert.equal(chainError(GNOKEY_PANIC), 'records: only Envydia systems may write records; caller g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4 (a wallet)');
});

test('chainError falls back to a useful line when no realm spoke', () => {
  assert.equal(chainError('--= Error =--\nDial tcp: connection refused\n--= /Error =--\n'), 'Dial tcp: connection refused');
  assert.notEqual(chainError('--= Error =--\n'), '--= Error =--');
  assert.equal(chainError(''), 'unknown error');
});

test('parseGnoValue reads the shapes qeval returns', () => {
  assert.equal(parseGnoValue('("c4" string)'), 'c4');
  assert.equal(parseGnoValue('(8 int)'), 8);
  assert.equal(parseGnoValue('(true bool)'), true);
});
