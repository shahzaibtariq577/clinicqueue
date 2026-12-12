/**
 * Turns "0321-1234567", "+92 321 1234567" or "03211234567" into "923211234567",
 * so the same phone number is never saved twice in different styles.
 */
export function normalizePhone(input: string): string {
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = '92' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('3')) digits = '92' + digits;
  return digits;
}

export const isValidPhone = (digits: string): boolean => /^\d{10,15}$/.test(digits);

/**
 * A Pakistan mobile number after normalizePhone: 92 + 3 + 9 more digits (12 digits in total),
 * for example 923211234567. WhatsApp links are built from this, so it must be exact.
 */
export const isValidPakistanMobile = (digits: string): boolean => /^923\d{9}$/.test(digits);

/** The last 10 digits of a phone number written in any style. Two numbers with the same key are the same phone. */
export function phoneKey(input: string): string {
  const digits = normalizePhone(input);
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * A regular expression that finds a saved phone number in ANY style
 * ("0321-1234567", "+92 321 1234567", "923211234567") that has the same last 10 digits.
 * It lets us spot older records that were saved before numbers were normalised.
 * Returns null when there are not enough digits to compare safely.
 */
export function phoneKeyRegex(input: string): RegExp | null {
  const key = phoneKey(input);
  if (key.length < 10) return null;
  return new RegExp(`${key.split('').join('[^0-9]*')}$`);
}
