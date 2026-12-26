import { test, expect } from "@playwright/test";
import { expectScreenFits, openSettings, resolveTableDeparture } from "./tableFlow";

test("Card7 conserve le lobby et synchronise la table à six", async ({ browser, baseURL }, info) => {
  test.setTimeout(90000);
  const host = await browser.newPage({ baseURL, viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, hasTouch: true });
  const guest = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    await host.goto("/");
    await host.getByRole("button", { name: "Jeux", exact: true }).click();
    await host.getByRole("button", { name: "Card7", exact: true }).click();
    await host.reload();
    await expect(host.locator(".brand img")).toHaveAttribute("alt", "Card7");
    await expect(host.locator(".home-identity")).toBeVisible();
    await host.screenshot({ path: info.outputPath("accueil.png"), scale: "css" });
    await host.getByRole("button", { name: "Créer un Hub" }).click();
    await host.getByRole("button", { name: "45 s" }).click();
    await host.getByRole("slider").press("End");
    await expect(host.getByRole("button", { name: "45 s" })).toHaveAttribute("aria-pressed", "true");
    await expect(host.getByText("300 points")).toBeVisible();
    await guest.goto("/");
    await guest.locator(".hub-item").filter({ hasText: "Card7" }).getByRole("button", { name: "Rejoindre" }).first().click();
    await expect(guest.getByRole("button", { name: "45 s" })).toHaveAttribute("aria-pressed", "true");
    await expect(host.locator(".lobby-players li")).toHaveCount(2);
    await host.screenshot({ path: info.outputPath("hub.png"), scale: "css" });
    for (let i = 0; i < 4; i++) await host.getByRole("button", { name: "Ajouter un bot" }).click();
    await expect(host.locator(".lobby-players li")).toHaveCount(6);
    await host.getByRole("button", { name: "Lancer la partie" }).click();
    for (const page of [host, guest]) await expect(page.locator(".c7-seat")).toHaveCount(6);
    for (let step = 0; step < 160; step++) {
      if (await host.getByRole("button", { name: "Encore", exact: true }).isVisible()) break;
      for (const page of [host, guest]) {
        const choice = page.locator(".c7-seat:enabled, .c7-actions button.c7-stop").first();
        if (await choice.isVisible()) await choice.click();
      }
      const next = host.getByText("Manche suivante", { exact: true });
      if (await next.isVisible()) await next.click();
      await host.waitForTimeout(180);
    }
    await expect(host.getByText("Encore", { exact: true })).toBeVisible();
    await expect(guest.locator(".c7-piles div > b")).toHaveText(await host.locator(".c7-piles div > b").innerText());
    await guest.screenshot({ path: info.outputPath("bureau.png") });
    for (const [width, height] of [[360, 640], [360, 780], [360, 800], [800, 360]]) {
      await host.setViewportSize({ width, height });
      await expectScreenFits(host);
      await expect(host.locator(".c7-actions")).toBeInViewport({ ratio: 1 });
      await host.screenshot({ path: info.outputPath("table-" + height + ".png"), scale: "css" });
    }
    await host.setViewportSize({ width: 360, height: 780 });
    const remaining = await host.locator(".c7-piles div > b").innerText();
    await host.getByText("Encore", { exact: true }).click();
    await expect(guest.locator(".c7-piles div > b")).not.toHaveText(remaining);
    const settings = await openSettings(host);
    await settings.getByRole("button", { name: "Règles du jeu" }).click();
    await expect(host.locator(".c7-samples button")).toHaveCount(19);
    await host.screenshot({ path: info.outputPath("cartes.png"), scale: "css" });
    const seven = host.locator(".c7-samples button").nth(7);
    await seven.click();
    await expect(seven).toHaveAttribute("aria-pressed", "true");
    await seven.click();
    await expect(host.locator(".c7-rules [aria-live] b")).toHaveText("0 pts");
    await host.locator(".c7-special").last().scrollIntoViewIfNeeded();
    await host.screenshot({ path: info.outputPath("speciales.png"), scale: "css" });
    await host.getByRole("button", { name: "Retour", exact: true }).click();
    for (const page of [guest, host]) {
      const dialog = page === guest ? await openSettings(page) : settings;
      await dialog.getByRole("button", { name: "Quitter la table", exact: true }).click();
      await resolveTableDeparture(page);
      await expect(page.locator(".c7-screen")).toHaveCount(0);
    }
  } finally {
    await guest.close();
    await host.close();
  }
});

test("Card7 retrouve la table locale après rechargement", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/");
  await page.getByRole("button", { name: "Jeux", exact: true }).click();
  await page.getByRole("button", { name: "Card7", exact: true }).click();
  await page.getByRole("switch", { name: "Mode hors ligne" }).click();
  await page.getByRole("button", { name: "Créer un hub hors ligne" }).click();
  await page.getByRole("button", { name: "Ajouter un bot" }).click();
  await page.getByRole("button", { name: "Lancer la partie" }).click();
  await expect(page.locator(".c7-seat")).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".c7-seat")).toHaveCount(2);
  await expectScreenFits(page);
  const settings = await openSettings(page);
  await settings.getByRole("button", { name: "Quitter la table", exact: true }).click();
  await resolveTableDeparture(page);
  await expect(page.locator(".c7-screen")).toHaveCount(0);
});

test("un arrivant Card7 attend la manche suivante et conserve sa place", async ({ browser, baseURL }) => {
  const host = await browser.newPage({ baseURL });
  const guest = await browser.newPage({ baseURL, viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, hasTouch: true });
  try {
    await host.goto("/");
    await host.getByRole("button", { name: "Jeux", exact: true }).click();
    await host.getByRole("button", { name: "Card7", exact: true }).click();
    await host.getByRole("button", { name: "Créer un Hub" }).click();
    await host.getByRole("button", { name: "Ajouter un bot" }).click();
    await host.getByRole("button", { name: "Lancer la partie" }).click();
    await expect(host.locator(".c7-screen")).toBeVisible();
    await guest.goto("/");
    await guest.locator(".hub-item").filter({ hasText: "Card7" }).getByRole("button", { name: "Rejoindre" }).first().click();
    await expect(guest.locator(".c7-screen")).toBeVisible();
    await expect(guest.locator(".c7-actions button")).toHaveCount(0);
    const next = host.getByRole("button", { name: "Manche suivante" });
    for (let i=0; i<120 && !await next.isVisible(); i++) {
      const choice = host.locator(".c7-seat:enabled, .c7-actions .c7-stop").first();
      if (await choice.isVisible()) await choice.click();
      await host.waitForTimeout(180);
    }
    await next.click();
    await expect(guest.locator(".c7-seat")).toHaveCount(3);
    await expect(guest.getByText("Tu joues à la prochaine manche")).toHaveCount(0);
    for (const page of [guest, host]) {
      const dialog = await openSettings(page);
      await dialog.getByRole("button", { name: "Quitter la table", exact: true }).click();
      await resolveTableDeparture(page);
    }
  } finally { await host.close(); await guest.close(); }
});
