import { test, expect } from '../helpers/test-base';
import { formatPhoneMask, handlePhoneInputChange, normalizePhoneNumber } from '../../src/shared/lib/format/phone';

test('pasting a full replacement phone preserves every digit; deleting a mask separator still deletes a digit', () => {
  const current = formatPhoneMask('+79910005316');
  const replaced = handlePhoneInputChange('+79900053164', current);
  expect(replaced).toBe('+7 (990) 005-31-64');
  expect(normalizePhoneNumber(replaced)).toBe('+79900053164');
  expect(handlePhoneInputChange(current.replace('-', ''), current)).toBe('+7 (991) 000-53-1');
});
