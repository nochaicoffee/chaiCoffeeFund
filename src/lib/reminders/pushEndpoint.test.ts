import { describe, expect, it } from "vitest";
import { deviceName, keyBytes, needsHomeScreen } from "./browser";
import { isPushEndpoint } from "./pushEndpoint";

describe("isPushEndpoint", () => {
  it("accepts the browsers' push services", () => {
    for (const url of ["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/QGx", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-par02p.notify.windows.com/w/?token=x"]) {
      expect(isPushEndpoint(url), url).toBe(true);
    }
  });

  it("refuses any other address, so the server can't be made to call one", () => {
    for (const url of ["http://fcm.googleapis.com/x", "https://example.com/x", "https://fcm.googleapis.com.evil.example/x", "https://evilpush.apple.com.example/x", "https://notfcm.googleapis.com/x",
      "https://user:pw@web.push.apple.com/x", "https://web.push.apple.com:8443/x", "https://127.0.0.1/x", "https://169.254.169.254/x", "not a url", ""]) {
      expect(isPushEndpoint(url), url).toBe(false);
    }
  });
});

describe("the browser helpers", () => {
  it("turns a base64url key into its bytes", () => {
    expect(Array.from(keyBytes("AQID-_8"))).toEqual([1, 2, 3, 251, 255]);
  });

  it("names the device from its user agent", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("iPhone");
    expect(deviceName("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).toBe("Android");
    expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("Mac");
    expect(deviceName("something else")).toBe("Browser");
  });

  it("asks only an iPhone or iPad that isn't running from the Home Screen to add it first", () => {
    expect(needsHomeScreen("Mozilla/5.0 (iPhone; CPU iPhone OS)", false)).toBe(true);
    expect(needsHomeScreen("Mozilla/5.0 (iPhone; CPU iPhone OS)", true)).toBe(false);
    expect(needsHomeScreen("Mozilla/5.0 (Linux; Android 15)", false)).toBe(false);
  });
});
