import { expect, test, type Page } from "@playwright/test";

const api = "http://127.0.0.1:15301/api";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact:true });

test("Président • accès, table, résultats, échange, reprise et statistiques", async ({ browser, baseURL }, info) => {
  test.setTimeout(155_000);
  const mobile = await browser.newContext({ baseURL, viewport:{ width:360, height:780 }, deviceScaleFactor:3, isMobile:true, hasTouch:true });
  const page = await mobile.newPage();
  const other = await browser.newPage({ baseURL });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const shot = (name:string) => page.screenshot({path:info.outputPath(name+".png"),scale:"css"});
  try {
    for (const [p, handle] of [[page,"Kevin"],[other,"AutreCompte"]] as const) {
      expect((await p.request.post(api + "/accounts", { headers:{Origin:baseURL!}, data:{handle,password:"essai"} })).ok()).toBe(true);
      await p.goto("/");
      await button(p,"Jeux").click();
    }
    await other.locator('button[data-game="president"]').click();
    expect((await other.request.get(api + "/president/profile")).status()).toBe(200);
    await page.locator('button[data-game="president"]').click();
    await expect(page.locator(".home-page")).toHaveAttribute("data-game","president");
    await button(page,"Médailles").click();
    await expect(page.locator(".reward-category")).toHaveCount(15);
    await expect(page.locator(".c7-tiers i")).toHaveCount(105);
    await shot("medailles");
    await page.locator(".reward-category").first().click();
    await expect(page.getByRole("dialog").locator(".reward-hand-card")).toHaveCount(7);
    await button(page,"Fermer les paliers").click();
    await button(page,"Accueil").click();
    await button(page,"Créer un Hub").click();
    await button(page,"Ajouter un bot").click();
    await expect(page.locator(".lobby-players li")).toHaveCount(2);
    await expect(other.locator(".hub-item").filter({hasText:"Hub de Kevin"})).toBeVisible();
    await expect(button(page,"Échanges")).toHaveAttribute("aria-pressed","true");
    await expect(button(page,"Échanges")).toHaveText("Échanges");
    await expect(page.locator("meta[name=theme-color]")).toHaveAttribute("content","#310918");
    await shot("hub");
    await button(page,"Lancer la partie").click();
    await expect(page.locator(".first-game-countdown")).toBeVisible();
    await shot("decompte");
    const cards = page.locator(".pr-fan button");
    await expect(cards).toHaveCount(26,{timeout:15000});
    for (const [width,height] of [[360,640],[360,780],[360,800],[780,360],[1280,800]]) {
      await page.setViewportSize({width,height});
      expect(await page.locator(".pr-table").evaluate(el=>el.scrollWidth <= el.clientWidth+2 && el.scrollHeight <= el.clientHeight+2)).toBe(true);
      await shot("table-"+width+"-"+height);
    }
    await page.setViewportSize({width:360,height:780});
    await page.reload();
    await expect(page.locator(".pr-table")).toBeVisible({timeout:15000});
    await expect(cards.first()).toBeVisible();
    await button(page,"Mettre la partie en pause").click();
    await expect(page.locator(".table-pause-panel")).toBeVisible();
    // Sample a play from the opponent's hand at the top of the two-player table.
    await page.locator(".pr-flights").evaluate(layer => {
      const observer = new MutationObserver(() => {
        const face = layer.firstElementChild as HTMLElement | null;
        if (!face || face.offsetTop > layer.clientHeight / 3) return;
        const moves = layer.getAnimations({subtree:true});
        if (!moves.length) return;
        observer.disconnect();
        layer.setAttribute("data-sampled", "true");
        for (const move of moves) {
          move.pause();
          move.currentTime = Number(move.effect!.getTiming().duration) * .45;
        }
      });
      observer.observe(layer, {childList:true});
    });
    await button(page,"Reprendre la partie").click();
    await expect(page.locator(".table-pause-panel")).toHaveCount(0,{timeout:10000});
    const result = page.locator(".pr-results");
    let captured = false;
    await expect.poll(async () => {
      if (await result.isVisible()) return true;
      if (!captured && await page.locator(".pr-flights[data-sampled]").count()) {
        const moving = page.locator(".pr-flights");
        const inFlight = await moving.evaluate(layer => {
          const face = layer.firstElementChild;
          if (!face) return false;
          const y = face.getBoundingClientRect().top;
          const from = layer.getBoundingClientRect().top + (face as HTMLElement).offsetTop;
          return y - from > 10;
        });
        expect(inFlight).toBe(true);
        await shot("depose");
        await moving.evaluate(layer => layer.getAnimations({subtree:true}).forEach(move => move.play()));
        captured = true;
      }
      await page.evaluate(() => {
        const press = (selector:string) => {
          const btn = document.querySelector<HTMLButtonElement>(selector);
          if (!btn) return false;
          btn.click();
          return true;
        };
        if (!press(".pr-control .pr-gold:enabled") && !press(".pr-control button:enabled"))
          press('.pr-fan button:enabled:not([aria-pressed="true"])');
      });
      return false;
    },{timeout:100000,intervals:[180]}).toBe(true);
    expect(captured).toBe(true);
    await expect(page.locator(".pr-lines li")).toHaveCount(2);
    await expect(button(page,"Manche suivante")).toBeEnabled();
    await expect(page.locator(".pr-medal")).toHaveCount(0);
    await expect(result).not.toContainText("pt bonus");
    await shot("resultats");
    const profile = await (await page.request.get(api+"/president/profile")).json();
    expect(profile.counts[5]).toBe(1);
    expect(profile.counts[0]+profile.counts[4]).toBe(1);
    await button(page,"Jokers").click();
    await expect(page.locator(".pr-options button").first()).toHaveAttribute("aria-pressed","true");
    await button(page,"Manche suivante").click();
    await expect(page.locator(".pr-center")).toContainText("Échanges",{timeout:12000});
    await shot("echange");
    await expect.poll(async () => {
      if (await page.locator(".pr-center").getByText("Échanges").count() === 0) return true;
      await page.evaluate(() => {
        const give = document.querySelector<HTMLButtonElement>(".pr-control .pr-gold:enabled");
        if (give) give.click();
        else document.querySelector<HTMLButtonElement>(".pr-fan button:enabled")?.click();
      });
      return false;
    }, {timeout:8000}).toBe(true);
    await expect(page.locator(".pr-fan [data-new=true]")).toHaveCount(1);
    await shot("reception");
    await expect(page.locator(".pr-fan [data-new=true]")).toHaveCount(0,{timeout:6500});
    await button(page,"Paramètres du jeu").click();
    await page.locator("dialog[open]").getByRole("button",{name:/Quitter/}).click();
    await button(page,"Confirmer le départ").click();
    await expect(page.getByText("Résultats depuis ta connexion")).toBeVisible();
    await expect(page.locator(".pr-paper")).toHaveCount(2);
    await expect(page.locator(".pr-position")).toHaveCount(5);
    await expect(page.locator(".pr-medal")).toContainText("Vétéran");
    await shot("session");
    await page.locator(".pr-home").click();
    await button(page,"Mes stats").click();
    await expect(page.getByText("Positions en fin de manche")).toBeVisible();
    await shot("statistiques");
    await button(page,"Accueil").click();
    for (const n of [4,6]) {
      await button(page,"Créer un Hub").click();
      for (let count=2; count<=n; count++) {
        await button(page,"Ajouter un bot").click();
        await expect(page.locator(".lobby-players li")).toHaveCount(count);
      }
      await button(page,"Lancer la partie").click();
      await expect(page.locator(".pr-seat")).toHaveCount(n-1,{timeout:15000});
      await expect(cards.first()).toBeVisible();
      await shot("table-"+n);
      if (n === 4) {
        await button(page,"Paramètres du jeu").click();
        await page.locator("dialog[open]").getByRole("button",{name:/Quitter/}).click();
        await button(page,"Confirmer le départ").click();
      }
    }
    expect(errors).toEqual([]);
  } finally { await mobile.close(); await other.close(); }
});

test("Président à six • hub privé, swipe, mains séparées, rappel et double échange", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const clients: Page[] = [];
  for (const handle of ["AnaRoyal","LeoRoyal"]) {
    const page = await browser.newPage({ baseURL, viewport:{ width:360,height:780 }, deviceScaleFactor:3, isMobile:true, hasTouch:true });
    expect((await page.request.post(api + "/accounts",{headers:{Origin:baseURL!},data:{handle,password:"essai"}})).ok()).toBe(true);
    await page.goto("/");
    await button(page,"Jeux").click();
    await page.locator('button[data-game="president"]').click();
    clients.push(page);
  }
  const [host, guest] = clients;
  const shot = (name:string, page = host) => page.screenshot({path:info.outputPath(name+".png"),scale:"css"});
  try {
    await button(host,"Créer un Hub").click();
    await button(host,"Options").click();
    await button(host,"Hub Amis").click();
    await expect(button(host,"Hub Amis")).toHaveAttribute("aria-pressed","true");
    await button(host,"Hub Amis").click();
    await button(host,"Hub Privé").click();
    await expect(button(host,"Hub Privé")).toHaveAttribute("aria-pressed","true");
    const listing = guest.locator(".hub-item").filter({hasText:"Hub de AnaRoyal"});
    await expect(listing).toContainText("Hub Privé");
    await listing.getByRole("button",{name:"Rejoindre"}).click();
    await button(host,"Accepter LeoRoyal").click();
    await expect(guest.locator(".lobby-players li")).toHaveCount(2);
    await shot("options");
    for (const [direction, game] of [[1,"card7"],[-1,"president"]] as const) {
      await host.locator("#lobby-title").evaluate((el, direction) => {
        const point = (x:number) => new Touch({identifier:1,target:el,clientX:x,clientY:120});
        el.dispatchEvent(new TouchEvent("touchstart",{bubbles:true,touches:[point(165)]}));
        el.dispatchEvent(new TouchEvent("touchend",{bubbles:true,changedTouches:[point(165+direction*100)]}));
      }, direction);
      for (const page of clients) await expect(page.locator(".home-page")).toHaveAttribute("data-game",game);
      await expect(button(host,"Hub Privé")).toHaveAttribute("aria-pressed","true");
    }
    await button(host,"Partie anonyme").click();
    await expect(button(host,"Partie anonyme")).toHaveAttribute("aria-pressed","true");
    for (let i=3;i<=6;i++) {
      await button(host,"Ajouter un bot").click();
      await expect(host.locator(".lobby-players li")).toHaveCount(i);
    }
    await button(host,"Lancer la partie").click();
    for (const page of clients) {
      await expect(page.locator(".pr-fan button")).toHaveCount(8,{timeout:10000});
      await expect(page.locator(".pr-table")).not.toContainText(/AnaRoyal|LeoRoyal/);
      await expect(page.locator('[data-active="true"] .pr-time')).toHaveCount(1);
      await expect(page.locator('[data-active="false"] .pr-time')).toHaveCount(0);
    }
    const hands = await Promise.all(clients.map(page => page.locator(".pr-fan .pr-face").evaluateAll(els => els.map(el=>el.getAttribute("data-card")))));
    expect(new Set(hands.flat()).size).toBe(16);
    let reminder = false, auto = false;
    await expect.poll(async () => {
      if (await host.locator(".pr-results").count()) return true;
      for (const page of clients) {
        if (!await page.locator(".pr-self[data-active=true]").count()) continue;
        if (!reminder && await page.locator(".pr-self .pr-time").filter({hasText:/^(30|2\d) s/}).count()) {
          await expect(page.locator(".c7-reminder")).toBeVisible({timeout:7500});
          expect(await page.locator(".c7-reminder").evaluate(el =>
            el.getBoundingClientRect().top > document.querySelector(".pr-center")!.getBoundingClientRect().bottom)).toBe(true);
          await shot("rappel",page);
          reminder = true;
        }
        if (!auto && await page.locator(".pr-hint br").count()) {
          await shot("passe",page);
          auto = true;
        }
        await page.evaluate(() => {
          const play = document.querySelector<HTMLButtonElement>(".pr-control .pr-gold:enabled");
          const pass = document.querySelector<HTMLButtonElement>(".pr-control button:enabled");
          const pick = document.querySelector<HTMLButtonElement>(".pr-fan button:enabled");
          if (play) play.click();
          else if (document.querySelector('.pr-fan [aria-pressed=true], .pr-hint br')) pass?.click();
          else pick?.click();
        });
      }
      return false;
    },{timeout:130000,intervals:[150]}).toBe(true);
    expect(reminder).toBe(true);
    await expect(host.locator(".pr-results tbody tr")).toHaveCount(6);
    await expect(button(host,"Manche suivante")).toBeEnabled();
    await expect(host.locator(".pr-scroll")).toBeVisible();
    await host.setViewportSize({width:360,height:640});
    expect(await host.locator(".pr-scroll").evaluate(el =>
      el.querySelector("table")!.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom)).toBe(true);
    await shot("resultats-6");
    await host.setViewportSize({width:360,height:780});
    await button(host,"Manche suivante").click();
    await expect(host.locator(".pr-center")).toContainText("Échanges",{timeout:9000});
    await expect.poll(async () => {
      if (await host.locator(".pr-exchange").count()) return true;
      await Promise.all(clients.map(page => page.evaluate(() => {
        const btn = document.querySelector<HTMLButtonElement>(".pr-control .pr-gold:enabled")
          ?? document.querySelector<HTMLButtonElement>('.pr-fan button:enabled[aria-pressed=false]');
        btn?.click();
      })));
      return false;
    },{intervals:[100],timeout:8000}).toBe(true);
    const packets = host.locator(".pr-exchange > div");
    await expect(packets).toHaveCount(4);
    await expect.poll(() => packets.evaluateAll(els => els.map(el => el.getAnimations()[0]?.effect?.getTiming().delay))).toEqual([1800,1800,0,0]);
    await host.waitForTimeout(540);
    await shot("echange-vice");
    await host.waitForTimeout(1640);
    await shot("echange-president");
    await expect(host.locator(".pr-exchange")).toHaveCount(0);
    await expect(host.locator(".pr-info .pr-role")).toHaveCount(6);
    await shot("manche-2");
  } finally { await Promise.all(clients.map(p=>p.close())); }
});
