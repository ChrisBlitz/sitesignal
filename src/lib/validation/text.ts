/**
 * Spaces, control and format characters, and fillers that show as nothing. The
 * database holds the same list in private.is_blank, and a test compares them.
 */
const INVISIBLE =
  /[\s\u0001-\u001f\u007f-\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{e0000}-\u{e0fff}]/gu;

export const isBlank = (value: string): boolean => value.replace(INVISIBLE, "") === "";

/** For an optional field: empty is fine, invisible characters alone are not. */
export const emptyOrVisible = (value: string): boolean => value === "" || !isBlank(value);

export const INVISIBLE_MESSAGE = "This holds only invisible characters. Type it again.";
