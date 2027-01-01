import { expect, test, type Page } from "@playwright/test";

const api = "http://127.0.0.1:15301/api";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact:true });

test("Président privé • accès, table, résultats, échange, reprise et statistiques", async ({ browser, baseURL }, info) => {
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
    await expect(other.locator('[data-game="president"]')).toHaveCount(0);
    expect((await other.request.get(api + "/president/profile")).status()).toBe(403);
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
    const hubId = await page.evaluate(() => JSON.parse(sessionStorage.getItem("ficodutch-hub-session")!).hubId);
    await expect(other.locator(".hub-item").filter({hasText:"Hub de Kevin"})).toHaveCount(0);
    const refusals = await other.evaluate(async hubId => {
      const modulePath = "/src/network/socket.ts";
      const { socket } = await import(modulePath);
      const event = (type:string, payload:unknown) => new Promise(resolve => {
        socket.once("hub:error",resolve);
        socket.emit(type,payload);
      });
      return [await event("hub:create",{gameId:"president",handle:"Kevin"}),await event("hub:join",{hubId})];
    },hubId);
    expect(refusals).toEqual(["Jeu indisponible.","Hub indisponible."]);
    await button(other,"Fermer les jeux").click();
    await button(other,"Créer un Hub").click();
    await expect(other.locator(".lobby-players li")).toHaveCount(1);
    const switched = await other.evaluate(async () => {
      const modulePath = "/src/network/socket.ts";
      const { socket } = await import(modulePath);
      const { hubId } = JSON.parse(sessionStorage.getItem("ficodutch-hub-session")!);
      return socket.timeout(3000).emitWithAck("hub:change-game",{hubId,gameId:"president",gameNumber:1});
    });
    expect(switched).toBe(false);
    await shot("hub");
    await button(page,"Lancer la partie").click();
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
    await expect(page.locator(".pr-medal")).toBeVisible();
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
    await button(page,"Paramètres du jeu").click();
    await page.locator("dialog[open]").getByRole("button",{name:/Quitter/}).click();
    await button(page,"Confirmer le départ").click();
    await expect(page.getByText("Résultats depuis ta connexion")).toBeVisible();
    await shot("session");
    await button(page,"Accueil").click();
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
