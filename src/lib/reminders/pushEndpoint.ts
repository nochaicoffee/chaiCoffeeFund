/**
 * The push services a browser can hand out (docs/adr/0019-reminders.md). The server sends to whatever address a device registered, so
 * only these are accepted: nothing can make the app call an address of someone's choosing.
 */
const HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

export function isPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.username === "" && url.password === "" && url.port === "" && HOSTS.some((host) => host.test(url.hostname));
}
