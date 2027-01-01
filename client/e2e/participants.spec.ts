import { test, expect } from "@playwright/test";
import { heardTone, observeAudio } from "./audioFlow";
import { guestIdentity, openManagement, expectScreenFits, openTwoPlayerHub, drawDeck, discardDrawn, expectLocalTurn,
  openSettings, resolveTableDeparture } from "./tableFlow";

test("Card7 conserve la cible à 4,9 s, affiche le rappel à 5 s et ne sonne qu’une fois", async ({page}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({width:360,height:640});
  await observeAudio(page);
  await page.goto("/");
  const click = (name:string) => page.getByRole("button",{name,exact:true}).click();
  await click("Jeux");
  await click("Card7");
  await page.getByRole("switch",{name:"Mode hors ligne"}).click();
  await click("Créer un hub hors ligne");
  await click("Ajouter un bot");
  await expect(page.locator(".lobby-players li")).toHaveCount(2);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+10_000));
  for (const [step,selector] of [".c7-draw", ".c7-stop", ".c7-hand button", ".c7-seat:enabled"].entries()) {
    const savedAt = await page.evaluate(async step => {
      localStorage.setItem("ficodutch-effects-volume",step === 3 ? "0" : "100");
      const db = await new Promise<IDBDatabase>(resolve => {
        const open = indexedDB.open("noknokdutch-offline");
        open.onsuccess = () => resolve(open.result);
      });
      const tx = db.transaction("tables","readwrite");
      const store = tx.objectStore("tables");
      const get = store.get("current");
      get.onsuccess = () => {
        const saved = get.result;
        const players = saved.hub.players.map(({id}: {id:string},i:number) => ({
          id, total:0, status:"active", drawn:true, cards:[{id:i,kind:"number",value:i+1}],
        }));
        const targetCard = step === 2 ? {kind:"erase",id:12} : step === 3 ? {kind:"minus",value:2,id:12} : undefined;
        saved.card7 = { settings:{goal:200,seconds:30}, players, first:0, next:1, version:20+step,
          history:[], phase:"playing", winners:[], roundWinners:[], stock:[{id:10,kind:"number",value:5}],
          discard:[], stack:[], decision:{seat:0, deadline:Date.now()+30000, targetCard} };
        store.put(saved,"current");
      };
      await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); });
      db.close();
      return Date.now();
    },step);
    await page.reload();
    const target = page.locator(selector).first();
    const reminder = page.locator(".c7-reminder");
    for (let i=0; i<30 && !await target.isVisible(); i++) {
      await page.clock.runFor(100);
      await page.waitForTimeout(70);
    }
    await expect(target).toBeVisible();
    const rect = await target.boundingBox();
    await page.clock.fastForward(4900 - (await page.evaluate(() => Date.now()) - savedAt));
    await expect(reminder).toHaveCount(0);
    await page.mouse.move(rect!.x+rect!.width/2, rect!.y+rect!.height/2);
    await page.mouse.down();
    await page.clock.fastForward(100);
    await expect(reminder).toBeVisible();
    expect(await target.boundingBox()).toEqual(rect);
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await page.clock.fastForward(100);
    expect(await heardTone(page,560)).toBe(step===3 ? 0 : 1);
    await page.mouse.up();
    await expect(reminder).toHaveCount(0);
    await expect(page.locator('.c7-seat[data-seat="3"] .c7-clock')).toBeVisible();
  }
});

test("Card7 synchronise le décompte, l’anonymat et le rappel sans déplacer la pioche", async ({ browser, baseURL }, info) => {
  test.setTimeout(60_000);
  const pages = await Promise.all([640, 780, 800].map(height => browser.newPage({
    baseURL, viewport: { width: 360, height }, hasTouch: true, deviceScaleFactor: 3,
  })));
  const [host, guest, spectator] = pages;
  try {
    await Promise.all(pages.map(page => page.goto("/")));
    await host.getByRole("button", { name: "Jeux", exact: true }).click();
    await host.getByRole("button", { name: "Card7", exact: true }).click();
    const [hostName, guestName, spectatorName] = await Promise.all(pages.map(p => guestIdentity(p).innerText()));
    await host.getByRole("button", { name: "Créer un Hub" }).click();
    const join = (page: typeof host) => page.locator(".hub-item").filter({ hasText: hostName })
      .getByRole("button", { name: "Rejoindre" }).click();
    await join(guest);
    await expect(host.locator(".lobby-players li")).toHaveCount(2);
    await host.getByRole("button", { name: "Options", exact: true }).click();
    await host.getByRole("button", { name: "Partie anonyme" }).click();
    await expect(guest.getByRole("button", { name: "Lancer la partie" })).toHaveCount(0);
    await host.getByRole("button", { name: "Lancer la partie" }).click();
    await expect(guest.locator(".pause-countdown-number")).toHaveText("3");
    await guest.screenshot({path: info.outputPath("decompte.png"), scale:"css"});
    await expect(host.locator(".pause-countdown-number")).toHaveText("2");
    await expect(guest.locator(".pause-countdown-number")).toHaveText("1");
    await expect(host.locator(".c7-seat")).toHaveCount(2);
    const names = await host.locator(".c7-name b").allTextContents();
    expect(names).toEqual(await guest.locator(".c7-name b").allTextContents());
    expect(names).not.toContain(hostName);
    expect(names).not.toContain(guestName);
    await expect(guest.locator(".c7-name strong")).toHaveCount(0);
    const active = await host.locator(".c7-draw").isVisible() ? host : guest;
    const draw = active.locator(".c7-draw");
    await expect(draw).toBeVisible();
    await join(spectator);
    await expect(spectator.locator(".spectator-banner")).toContainText("En attente de la prochaine manche");
    await expect(spectator.locator(".c7-seat")).toHaveCount(2);
    await expect(spectator.locator(".c7-actions button")).toHaveCount(0);
    await expect(spectator.locator(".spectator-banner")).not.toContainText(spectatorName);
    await spectator.locator(".table-emoji-trigger").click();
    await spectator.locator(".table-emoji-choice").first().click();
    await expect(host.locator(".spectator-banner h1")).toContainText("⏸");
    await expect(spectator.locator(".c7-seat").first()).toBeInViewport();
    await spectator.screenshot({path: info.outputPath("spectateur.png"), scale:"css"});
    const before = await draw.boundingBox();
    await expect(draw).toBeInViewport();
    await active.mouse.move(before!.x + 10, before!.y + 10);
    await active.mouse.down();
    await expect(active.locator(".c7-reminder")).toBeVisible({timeout:6000});
    await expect(spectator.locator(".c7-reminder")).toHaveCount(0);
    expect(await draw.boundingBox()).toEqual(before);
    await expect(active.locator(".c7-reminder")).toHaveCSS("pointer-events", "none");
    await active.screenshot({path: info.outputPath("rappel.png"), scale:"css"});
    await active.mouse.up();
    await expect(active.locator(".c7-reminder")).toHaveCount(0);
    const management = await openManagement(host);
    await expect(management).not.toContainText(guestName);
    await expect(management).not.toContainText(spectatorName);
    await management.getByRole("button",{name:/^Retirer /}).first().click();
    await expect(management.getByRole("button",{name:"Annuler"})).toBeVisible();
  } finally { await Promise.all(pages.map(p => p.close())); }
});

test("Dutch synchronise les réglages après la victoire et restaure les statistiques", async ({browser, baseURL}, info) => {
  test.setTimeout(160_000);
  const host = await browser.newPage({ baseURL, viewport:{ width:360, height:780 }, deviceScaleFactor:3 });
  const guest = await browser.newPage({ baseURL, viewport:{ width:1280, height:800 } });
  try {
    const start = await openTwoPlayerHub(host, guest, "Hote", "Invite");
    await host.getByRole("slider").press("Home");
    await host.getByRole("button", {name:"6 cartes",exact:true}).click();
    await start.click();
    await expect(host.locator(".position-bottom")).toBeVisible({ timeout: 24000 });
    for (let i=0; i<4; i++) {
      const first = await Promise.any([host,guest].map(async p => { await expectLocalTurn(p,26000); return p; }));
      const last = first === host ? guest : host;
      await drawDeck(first).click();
      await first.getByRole("button", { name:"Annoncer Dutch en fin de tour" }).click();
      await discardDrawn(first);
      await first.getByRole("button",{name:"Passer le pouvoir"}).click({ timeout:1200 }).catch(() => {});
      await expectLocalTurn(last, 10000);
      await drawDeck(last).click();
      await discardDrawn(last);
      await last.getByRole("button",{name:"Passer le pouvoir"}).click({ timeout:1200 }).catch(() => {});
      await expect(host.locator(".result-screen")).toBeVisible({timeout:16000});
      if (await host.locator(".c7-champions").isVisible()) break;
      await host.getByRole("button",{ name:"Manche suivante" }).click();
      await expect(host.locator(".result-screen")).toHaveCount(0,{timeout:6000});
    }
    await expect(host.locator(".c7-champions")).toContainText("Victoire");
    await expectScreenFits(host);
    await host.screenshot({path:info.outputPath("victoire.png"),scale:"css"});
    await guest.screenshot({path:info.outputPath("victoire-bureau.png"),scale:"css"});
    const variants = ".result-variant-tiles button[data-active]";
    const scores = await guest.locator(".score-ranking").innerText();
    for (let i=0;i<4;i++) {
      const button = host.locator(variants).nth(i);
      const old = await button.getAttribute("data-active");
      await button.click();
      await expect(guest.locator(variants).nth(i)).not.toHaveAttribute("data-active",old!);
    }
    expect(await guest.locator(".score-ranking").innerText()).toBe(scores);
    await host.getByRole("slider", {name:"Seuil de fin"}).press("ArrowRight");
    await guest.getByRole("button", { name:"Options", exact:true }).click();
    const threshold = guest.getByRole("slider", {name:"Seuil de fin"});
    await expect(threshold).toHaveAttribute("aria-valuetext","100 points");
    await expect(threshold).toBeDisabled();
    await host.getByRole("button", { name:"Nouvelle partie" }).click();
    await expect(guest.getByRole("region",{name:"Distribution des cartes"})).toBeVisible({timeout:7000});
    const menu = await openSettings(guest);
    await menu.getByRole("button", { name:"Quitter la table", exact:true }).click();
    await resolveTableDeparture(guest,true,"recap");
    await expect(guest.getByRole("heading",{name:"Statistiques de la partie"})).toBeVisible();
    await guest.screenshot({path:info.outputPath("statistiques.png"),scale:"css"});
  } finally { await host.close(); await guest.close(); }
});
