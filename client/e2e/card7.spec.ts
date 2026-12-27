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
    const menu = await openSettings(host);
    await host.screenshot({ path: info.outputPath("parametres.png"), scale: "css" });
    await menu.getByRole("button", { name: "Fermer les paramètres" }).click();
    await host.screenshot({ path: info.outputPath("accueil.png"), scale: "css" });
    await host.getByRole("button", { name: "Créer un Hub" }).click();
    await expect(host.getByRole("slider")).toHaveAttribute("aria-valuetext","200 points");
    await host.getByRole("button", { name: "45 s" }).click();
    await host.getByRole("slider").press("End");
    await expect(host.getByRole("button", { name: "45 s" })).toHaveAttribute("aria-pressed", "true");
    await expect(host.getByText("300 points")).toBeVisible();
    await guest.goto("/");
    await guest.locator(".hub-item").filter({ hasText: "Card7" }).getByRole("button", { name: "Rejoindre" }).first().click();
    await expect(guest.getByRole("button", { name: "45 s" })).toHaveAttribute("aria-pressed", "true");
    await expect(host.locator(".lobby-players li")).toHaveCount(2);
    for (const [selector, name] of [[".brand","NokNokDutch"], ["#lobby-title","Card7"]]) {
      await host.locator(selector).evaluate(node => {
        for (const type of ["touchstart", "touchend"]) {
          const touch = new Touch({ identifier: 1, target: node, clientX: type === "touchstart" ? 220 : 80, clientY: 40 });
          node.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: [touch], changedTouches: [touch] }));
        }
      });
      await expect(guest.locator(".brand img").first()).toHaveAttribute("alt", name);
      await expect(host.locator(".lobby-players li")).toHaveCount(2);
    }
    await expect(host.getByRole("button", { name: "30 s" })).toHaveAttribute("aria-pressed","true");
    await host.screenshot({ path: info.outputPath("hub.png"), scale: "css" });
    for (let i = 0; i < 4; i++) await host.getByRole("button", { name: "Ajouter un bot" }).click();
    await expect(host.locator(".lobby-players li")).toHaveCount(6);
    for (const page of [host, guest]) await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (document.querySelector(".c7-motion [data-move]")) {
          document.body.dataset.sawCard7Move = "yes";
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    await host.getByRole("button", { name: "Lancer la partie" }).click();
    for (const page of [host, guest]) await expect(page.locator(".c7-seat")).toHaveCount(6);
    for (let step = 0; step < 160; step++) {
      if (await host.getByRole("button", { name: "Piocher", exact: true }).isVisible()) break;
      for (const page of [host, guest]) {
        const choice = page.locator(".c7-seat:enabled, .c7-actions button:enabled").first();
        if (await choice.isVisible()) await choice.click();
      }
      const next = host.getByText("Manche suivante", { exact: true });
      if (await next.isVisible()) await next.click();
      await host.waitForTimeout(180);
    }
    await expect(host.getByText("Piocher", { exact: true })).toBeVisible();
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
    await host.getByText("Piocher", { exact: true }).click();
    await expect(guest.locator(".c7-piles div > b")).not.toHaveText(remaining);
    for (const page of [host, guest]) await expect(page.locator("body")).toHaveAttribute("data-saw-card7-move", "yes");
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
  test.setTimeout(80000);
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
    for (let i=0; i<270 && !await next.isVisible(); i++) {
      const choice = host.locator(".c7-seat:enabled, .c7-actions button:enabled").first();
      if (await choice.isVisible()) await choice.click();
      await host.waitForTimeout(180);
    }
    await expect(host.locator(".result-variant-tiles button")).toHaveCount(5);
    await host.getByRole("button", {name:"Gérer la table"}).click();
    await host.getByRole("dialog").getByRole("button", {name:"Ajouter un bot"}).click();
    await expect(host.locator("dialog[open] .hub-management-list li")).toHaveCount(3);
    await host.locator("dialog[open] .hub-management-list li").last().getByRole("button").click();
    await host.getByRole("button", {name:"Confirmer le retrait"}).click();
    await host.getByRole("button", {name:"Options",exact:true}).click();
    await host.getByRole("slider").press("End");
    await guest.getByRole("button", {name:"Options",exact:true}).click();
    await expect(guest.getByRole("slider")).toBeDisabled();
    await expect(guest.getByRole("slider")).toHaveAttribute("aria-valuetext","300 points");
    await host.getByRole("button", {name:"45 s",exact:true}).click();
    await expect(guest.getByRole("button", {name:"45 s",exact:true})).toHaveAttribute("data-active","true");
    await guest.getByLabel("Message du Hub").fill("Bonne manche");
    await guest.getByRole("button", {name:"Envoyer"}).click();
    await expect(host.getByRole("log")).toContainText("Bonne manche");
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

test("Card7 célèbre le sept, élimine sur doublon et rejoue hors ligne", async ({ browser, baseURL }, info) => {
  test.setTimeout(65000);
  const page = await browser.newPage({ baseURL, viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, hasTouch: true });
  try {
    await page.goto("/");
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await click("Jeux");
    await click("Card7");
    await page.getByRole("switch", { name: "Mode hors ligne" }).click();
    await click("Créer un hub hors ligne");
    await expect(page.getByRole("slider")).toHaveAttribute("aria-valuetext","200 points");
    await click("Gérer la table");
    await page.getByRole("dialog").getByRole("button", {name:"Ajouter un bot"}).click();
    await click("Fermer");
    await click("45 s");
    // Use a local test save to put the last decision under deterministic control.
    for (const draw of [0, 6, 7]) {
      await page.evaluate(async draw => {
        const db = await new Promise<IDBDatabase>(resolve => {
          const open = indexedDB.open("noknokdutch-offline");
          open.onsuccess = () => resolve(open.result);
        });
        const tx = db.transaction("tables","readwrite");
        const store = tx.objectStore("tables");
        const get = store.get("current");
        get.onsuccess = () => {
          const saved = get.result;
          const number = (value: number, id = value) => ({ id, kind: "number", value });
          const players = saved.hub.players.map(({id}: {id:string},i:number) => ({
            id, total: i ? (draw === 7 ? 221 : 0) : draw ? 190 : 100, status: i && draw ? "stopped" : "active",
            cards: i ? [number(12)] : [1,2,3,4,5,6].slice(draw ? 0 : 1).map(value => number(value)),
          }));
          saved.card7 = { settings: { goal: 200, seconds: 45 }, players, first: 0, next: 1, version: 5,
            history: [], phase: "playing", winners: [], roundWinners: [], stock: draw ? [number(draw,20)] : [number(12,22), number(0,25), {kind:"chance",id:24},
              {kind:"last",id:23}, {kind:"minus",value:2,id:26}, { kind: "four", id: 21 }], discard: [], stack: [],
            decision: { seat: 0, deadline: Date.now()+45000 } };
          store.put(saved, "current");
        };
        await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); });
        db.close();
      },draw);
      await page.reload();
      await click("Piocher");
      if (!draw) {
        await expect(page.locator(".c7-effect")).toContainText("Quatre à la suite");
        await expect(page.locator('.c7-seat[data-seat="0"] .c7-effect-card')).toBeVisible();
        await expect(page.locator(".c7-piles .c7-empty")).toBeVisible();
        await page.waitForTimeout(600);
        await page.screenshot({path: info.outputPath("effet.png"), scale:"css"});
        const self = page.locator('.c7-seat[data-seat="0"]');
        await self.click();
        await expect(page.locator(".c7-stop")).toBeDisabled();
        await page.waitForTimeout(2150);
        await expect(page.locator(".c7-effect")).toHaveCount(0);
        await expect(self.locator(".c7-forced")).toHaveText("4");
        await expect(self.locator(".c7-clock")).toBeVisible();
        const layout = async () => {
          const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
          const avatar = await box('.c7-seat[data-seat="0"] .player-avatar');
          const timer = await box(".c7-clock");
          const draw = await box(".c7-draw");
          const stop = await box(".c7-stop");
          const hand = await box('.c7-seat[data-seat="0"] .c7-hand');
          expect(draw.x + draw.width).toBeLessThan(avatar.x);
          expect(stop.x).toBeGreaterThan(timer.x + timer.width);
          expect(timer.x).toBeGreaterThan(avatar.x);
          expect(Math.abs(timer.y + timer.height/2 - avatar.y - avatar.height/2)).toBeLessThan(5);
          expect(hand.y).toBeGreaterThan(Math.max(draw.y + draw.height, stop.y + stop.height));
          const board = await box(".c7-board");
          expect(board.y + board.height - hand.y - hand.height).toBeLessThan(18);
        };
        await layout();
        await expect(self.locator(".c7-effect-card")).toBeVisible();
        await page.screenshot({path: info.outputPath("quatre.png"), scale:"css"});
        await page.setViewportSize({width:800,height:360});
        await expectScreenFits(page);
        await layout();
        await page.screenshot({path: info.outputPath("paysage.png"), scale:"css"});
        await page.setViewportSize({width:360,height:780});
        await click("Piocher");
        await expect(page.locator(".c7-effect, .c7-callout")).toHaveCount(0);
        await self.click();
        await expect(page.locator(".c7-effect, .c7-callout")).toHaveCount(0);
        await expect(page.locator(".c7-clock")).toHaveText(/4[45] s/);
        await expect(self.locator(".c7-forced")).toHaveText("3");
        await click("Piocher");
        await expect(self.locator(".c7-queued")).toHaveCount(1);
        await expect(self.locator(".c7-forced")).toHaveText("2");
        await expect(page.locator(".c7-seat:enabled")).toHaveCount(0);
        await page.waitForTimeout(800);
        await page.screenshot({path:info.outputPath("attente.png"),scale:"css"});
        await click("Piocher");
        await expect(self.locator('.c7-hand [data-kind="chance"]')).toBeVisible();
        await expect(self.locator(".c7-forced")).toHaveText("1");
        await click("Piocher");
        await expect(self.locator(".c7-queued")).toHaveCount(0);
        const bot = page.locator('.c7-seat[data-seat="3"]');
        await bot.click();
        await expect(bot.locator(".c7-clock")).toBeVisible();
        await expect(bot.locator(".c7-forced")).toHaveText("1");
        await page.waitForTimeout(850);
        await page.screenshot({path: info.outputPath("cascade.png"), scale:"css"});
        await expect(page.locator(".c7-draw")).toBeVisible({timeout:6000});
        await click("Stop");
        await expect(page.locator(".round-results")).toBeVisible();
        await click("Gérer la table");
        await page.screenshot({path: info.outputPath("gestion.png"), scale:"css"});
        await page.locator("dialog[open] .hub-management-list button").click();
        await click("Confirmer le retrait");
        await expect(page.getByRole("button",{name:"Manche suivante"})).toBeDisabled();
        await click("Gérer la table");
        await click("Ajouter un bot");
        await click("Fermer");
        await click("Manche suivante");
        await expect(page.locator(".c7-seat")).toHaveCount(2);
        await expect(page.locator(".c7-piles div > b")).toHaveText("94");
        continue;
      }
      const effect = page.locator(".c7-callout");
      await expect(effect).toContainText(draw === 7 ? "Sept d’or" : "Doublon");
      if (draw === 6) await expect(page.locator('.c7-hand [data-elimination]')).toHaveAttribute("data-card", "20");
      await effect.evaluate(async element => {
        const animation = element.getAnimations()[0];
        await animation.ready;
        if (animation.effect!.getTiming().duration !== 2000) throw new Error("Durée attendue de deux secondes");
      });
      await page.waitForTimeout(1300);
      await expect(effect).toHaveCSS("opacity", "1");
      await page.screenshot({ path: info.outputPath(draw === 7 ? "sept.png" : "doublon.png"), scale: "css" });
      await expect(page.locator(".round-results")).toBeVisible();
      const duplicate = page.locator(".result-hand [data-elimination]");
      if (draw === 6) {
        await expect(page.locator(".result-hands")).not.toContainText("Éliminé");
        await expect(duplicate).toHaveAccessibleName("Carte éliminatoire · 6");
        await expect(page.locator(".result-hand").filter({has: page.locator("[data-elimination]")}).locator(".result-points")).toHaveText("0");
        await page.screenshot({path: info.outputPath("elimination.png"), scale:"css"});
      } else await expect(duplicate).toHaveCount(0);
    }
    await expect(page.locator(".c7-champions")).toContainText("Victoire partagée");
    await expect(page.locator(".c7-champions b")).toHaveText(["233 pts","233 pts"]);
    await page.screenshot({ path: info.outputPath("rejouer.png"), scale: "css" });
    await click("Nouvelle partie");
    await expect(page.locator(".c7-seat")).toHaveCount(2);
    await expect(page.locator(".c7-seat .c7-name strong")).toHaveText(["0 pts","0 pts"]);
    await expect(page.locator(".c7-clock")).toHaveText(/4[45] s/);
  } finally { await page.close(); }
});

test("la revanche Card7 repart à zéro sur les deux appareils", async ({ browser, baseURL }, info) => {
  test.setTimeout(90000);
  const pages = await Promise.all([640,800].map(height => browser.newPage({
    baseURL, viewport: { width: 360, height }, deviceScaleFactor: 3, hasTouch: true,
  })));
  const [host, guest] = pages;
  try {
    await Promise.all(pages.map(page => page.goto("/")));
    await host.getByRole("button", { name: "Jeux", exact: true }).click();
    await host.getByRole("button", { name: "Card7", exact: true }).click();
    await host.getByRole("button", { name: "Créer un Hub" }).click();
    await host.getByRole("slider").press("Home");
    await host.getByRole("button", { name: "60 s" }).click();
    await guest.locator(".hub-item").filter({ hasText: "Card7" }).getByRole("button", { name: "Rejoindre" }).first().click();
    await expect(host.locator(".lobby-players li")).toHaveCount(2);
    await host.getByRole("button", { name: "Lancer la partie" }).click();
    await expect(host.locator(".c7-name b")).toHaveCount(2);
    await host.locator(".table-guide-trigger").click();
    await expect(host.locator(".c7-guide")).toBeVisible();
    await host.locator(".table-guide-trigger").click();
    await guest.locator(".table-emoji-trigger").click();
    await guest.locator(".table-emoji-choice").first().click();
    await expect(host.locator(".table-emoji")).toBeVisible();
    await host.getByRole("button",{name:"Mettre la partie en pause"}).click();
    await expect(guest.locator(".pause-chat")).toBeVisible();
    await host.getByRole("button",{name:"Reprendre la partie"}).click();
    await expect(guest.locator(".table-pause-overlay")).toHaveCount(0);
    const roster = await host.locator(".c7-name b").allTextContents();
    for (const page of pages) {
      await page.evaluate(() => {
        const timer = setInterval(() => {
          const table = document.querySelector(".game-screen");
          if (!table) return;
          if (table.querySelector(".round-results h1")?.textContent === "Fin de la partie") {
            clearInterval(timer);
            return;
          }
          const target = table.querySelector<HTMLButtonElement>(".c7-seat:enabled");
          const next = table.querySelector<HTMLButtonElement>(".round-results .result-primary");
          const stop = table.querySelectorAll('.c7-seat[data-seat="0"] .c7-hand .c7-card').length >= 3;
          const action = table.querySelector<HTMLButtonElement>(stop ? ".c7-actions .c7-stop" : ".c7-actions .c7-draw");
          (target ?? next ?? (action?.disabled ? table.querySelector<HTMLButtonElement>(".c7-actions .c7-draw") : action))?.click();
        }, 230);
      });
    }
    const replay = host.getByRole("button", { name: "Nouvelle partie" });
    await expect(replay).toBeVisible({ timeout: 70000 });
    await expect(guest.getByText("Fin de la partie")).toBeVisible();
    await expect(guest.getByRole("button", { name: "Nouvelle partie" })).toHaveCount(0);
    await host.screenshot({path: info.outputPath("finale.png"),scale:"css"});
    await host.getByRole("button", {name:"Options",exact:true}).click();
    const difficulty = host.locator(".result-options [data-bot-difficulty]");
    const previous = await difficulty.getAttribute("data-bot-difficulty");
    await difficulty.click();
    await expect(difficulty).not.toHaveAttribute("data-bot-difficulty",previous!);
    await expect(guest.locator("[data-bot-difficulty]")).toHaveAttribute("data-bot-difficulty",
      await difficulty.getAttribute("data-bot-difficulty") ?? "");
    await host.screenshot({path: info.outputPath("options.png"),scale:"css"});
    await host.getByRole("slider").press("End");
    await expect(host.getByText("300 points")).toBeVisible();
    await replay.click();
    for (const page of pages) {
      await expect(page.locator(".c7-name strong")).toHaveText(["0 pts","0 pts"]);
      expect((await page.locator(".c7-name b").allTextContents()).sort()).toEqual(roster.slice().sort());
      await expect(page.locator(".c7-clock")).toHaveText(/(60|59) s/);
    }
    for (const page of [guest,host]) {
      const dialog = await openSettings(page);
      await dialog.getByRole("button", { name: "Quitter la table", exact: true }).click();
      await resolveTableDeparture(page);
    }
  } finally { await Promise.all(pages.map(page => page.close())); }
});
