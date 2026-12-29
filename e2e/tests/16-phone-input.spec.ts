import { test, expect } from '../helpers/test-base';
import { formatPhoneMask, handlePhoneInputChange, normalizePhoneNumber } from '../../src/shared/lib/format/phone';

test('pasting a full replacement phone preserves every digit; deleting a mask separator still deletes a digit', () => {
  const current = formatPhoneMask('+79910005316');
  const replaced = handlePhoneInputChange('+79900053164', current);
  expect(replaced).toBe('+7 (990) 005-31-64');
  expect(normalizePhoneNumber(replaced)).toBe('+79900053164');
  expect(handlePhoneInputChange(current.replace('-', ''), current)).toBe('+7 (991) 005-31-6');
  expect(handlePhoneInputChange('+79910005316', current)).toBe(current);
});


test('pasting a full phone after the automatic country prefix preserves the number', () => {
  for (const number of ['+79954835390', '79954835390', '89954835390']) {
    const value = handlePhoneInputChange('+7 (' + number, '+7 (');
    expect(normalizePhoneNumber(value)).toBe('+79954835390');
  }
  expect(normalizePhoneNumber(handlePhoneInputChange('+7 (9954835390', '+7 ('))).toBe('+79954835390');
});
