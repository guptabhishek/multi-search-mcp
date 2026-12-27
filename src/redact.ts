/** Strip credentials, query strings and fragments from URLs in a message, and bound its length. */
export function redactMessage(message: string): string {
  return message
    .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (raw) =>
      raw.replace(/\/\/[^/?#]*@/, '//').replace(/[?#].*$/, ''))
    .slice(0, 500);
}
