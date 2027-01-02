const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
const defaultViewport = viewport?.content ?? "";
const edges = ["top", "right", "bottom", "left"] as const;
const themes = { dutch: "#102f29", card7: "#04152b", president: "#310918" };
let game: keyof typeof themes = "dutch";
let home = false;
let nativeLayout: MessagePort | undefined;
let insetsReady = false;

window.addEventListener("message", (event) => {
  const port = event.ports?.[0];
  if (event.data !== "ficodutch:home-layout" || !port || event.source !== null) return;
  nativeLayout?.close();
  nativeLayout = port;
  insetsReady = false;
  port.onmessage = ({ data }) => {
    if (nativeLayout !== port || typeof data !== "string") return;
    const insets = data.split(",").map(Number);
    if (insets.length !== edges.length || insets.some((inset) => !Number.isFinite(inset) || inset < 0)) return;
    edges.forEach((edge, index) => document.documentElement.style.setProperty(`--native-safe-${edge}`, `${insets[index]}px`));
    if (insetsReady) return;
    insetsReady = true;
    publishLayout(port);
  };
});

function publishLayout(port: MessagePort) {
  // Keep the original layout messages compatible with installed versions of the app.
  port.postMessage("theme:" + game);
  port.postMessage(home ? "home" : "screen");
}

export function updateHomeLayout(active: boolean, selected: keyof typeof themes) {
  game = selected;
  let theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!theme) {
    theme = document.createElement("meta");
    theme.name = "theme-color";
    document.head.append(theme);
  }
  theme.content = themes[game];
  home = active;
  if (viewport) viewport.content = active ? `${defaultViewport}, viewport-fit=cover` : defaultViewport;
  if (insetsReady && nativeLayout) publishLayout(nativeLayout);
}
