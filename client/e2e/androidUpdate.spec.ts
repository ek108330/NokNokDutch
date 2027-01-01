import { expect, test, type Page } from "@playwright/test";
import { openSettings, resolveTableDeparture } from "./tableFlow";

test.use({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

async function androidOffline(page: Page) {
  const requests = { loads: 0, checks: 0, available: true };
  await page.addInitScript(() => {
    Object.assign(window, { noknokDutchNativeOnline: sessionStorage.getItem("online") === "yes" });
    if (!sessionStorage.getItem("online")) localStorage.setItem("cardz-game", "card7");
  });
  await page.route("/", async route => {
    if (route.request().method() !== "HEAD") {
      if (route.request().isNavigationRequest()) requests.loads++;
      return route.continue();
    }
    requests.checks++;
    if (!requests.available) return route.fulfill({ status: 503 });
    const revision = requests.loads === 1 ? "1".repeat(40) : "abcdef0123456789abcdef0123456789abcdef01";
    return route.fulfill({ headers: { "X-Cardz-Revision": revision } });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Créer un hub hors ligne" })).toBeVisible();
  return requests;
}

async function reconnect(page: Page) {
  await page.evaluate(() => {
    sessionStorage.setItem("online", "yes");
    Object.assign(window, { noknokDutchNativeOnline: true });
    window.dispatchEvent(new CustomEvent("ficodutch:native-network", { detail: true }));
  });
}

test("Android attend le retour du site puis actualise Card7 une seule fois", async ({ page }) => {
  const requests = await androidOffline(page);
  requests.available = false;
  await reconnect(page);
  await expect.poll(() => requests.checks).toBe(1);
  expect(requests.loads).toBe(1);
  requests.available = true;
  await expect.poll(() => requests.loads, { timeout: 10_000 }).toBe(2);
  await expect(page.getByRole("switch", { name: "Mode hors ligne" })).toBeVisible();
  await expect.poll(() => requests.checks).toBe(3);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("cardz-online-retry"))).toBeNull();
  await reconnect(page);
  await expect(page.locator(".brand img")).toHaveAttribute("alt", "Card7");
  expect(requests.loads).toBe(2);
});

test("Android conserve la table Card7 hors ligne et actualise après le départ", async ({ page }) => {
  const requests = await androidOffline(page);
  await page.getByRole("button", { name: "Créer un hub hors ligne" }).click();
  await page.getByRole("button", { name: "Ajouter un bot" }).click();
  await page.getByRole("button", { name: "Lancer la partie" }).click();
  await expect(page.locator(".c7-seat")).toHaveCount(2);
  const connected = page.waitForEvent("console", msg => msg.text().startsWith("FicoDutch connecté au serveur"));
  await reconnect(page);
  await connected;
  const settings = await openSettings(page);
  expect(requests.checks).toBe(0);
  expect(requests.loads).toBe(1);
  await settings.getByRole("button", { name: "Quitter la table", exact: true }).click();
  await resolveTableDeparture(page);
  await expect.poll(() => requests.loads).toBe(2);
  await expect(page.getByRole("button", { name: "Créer un Hub", exact: true })).toBeVisible();
});
