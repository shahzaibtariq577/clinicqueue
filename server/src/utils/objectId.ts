export const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
export const isObjectId = (value: string): boolean => OBJECT_ID_REGEX.test(value);
