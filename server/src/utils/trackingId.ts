// A trackingId is 16 random bytes in base64url = exactly 22 characters.
const TRACKING_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export const isTrackingId = (value: unknown): value is string =>
  typeof value === 'string' && TRACKING_ID_PATTERN.test(value);
