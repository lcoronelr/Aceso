export function extractCookie(
  setCookieHeader: string[] | undefined,
  name: string,
): string | undefined {
  const raw = setCookieHeader?.find((cookie) => cookie.startsWith(`${name}=`));
  if (!raw) {
    return undefined;
  }
  const value = raw.split(';')[0]?.split('=')[1];
  return value ? decodeURIComponent(value) : undefined;
}
