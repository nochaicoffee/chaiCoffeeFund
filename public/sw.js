// The service worker for the morning reminder notification (docs/adr/0019-reminders.md). It does nothing else:
// it caches no page and touches no request, so the app behaves the same with or without it.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  // A push must always show something, or the browser shows its own notice and may drop the permission.
  event.waitUntil(
    self.registration.showNotification(message.title || "chaiCoffeeFund", {
      body: message.body || "Open the app to see what needs you.",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "chai-reminders",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => "focus" in w);
      return open ? open.focus() : self.clients.openWindow("/");
    }),
  );
});
