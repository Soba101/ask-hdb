// A phone layout of the same nodes: remember every slot before moving anything.
import { sheetGestures } from "./sheet-gestures.js";
const $ = (id) => document.getElementById(id);
export function initSheet({ chat = () => {} } = {}) {
  // The sheet system runs at every width. On a wide screen the sheet is a panel docked on the left, always open.
  const mobile = window.matchMedia("(min-width: 0px)"), wide = window.matchMedia("(min-width: 801px)");
  const side = $("side"), app = $("app"), header = side.querySelector("header");
  let enabled = false, state = 0, pixels = 0, map = null, selected = !$("card").hidden, place = null;
  let slots = [], content, peek, handle, observer, cancelDrag = () => {};
  const points = () => {
    const available = Math.max(0, window.innerHeight - keyboard());
    // The search bar is the chat input on a phone, so the full sheet stops below it instead of covering it.
    const bar = $("topbar").getBoundingClientRect?.().bottom || 0;
    // Measured from the keyboard top, so the open keyboard never lets the sheet climb over the input.
    const room = bar ? available - bar - 8 : Infinity;
    // Peek ends at the bottom of its own block, so no sliver of the tabs below shows.
    const fit = peek?.getBoundingClientRect?.().bottom - side.getBoundingClientRect?.().top;
    return [Math.min(fit > 0 ? Math.ceil(fit) : 112, 112, available), Math.min(window.innerHeight * .5, available, room),
      Math.min(window.innerHeight * .92, available, room)];
  };
  function keyboard() {
    const viewport = window.visualViewport;
    return viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
  }
  function preview(value) {
    pixels = value;
    app.style.setProperty("--sheet-h", value + "px");
    side.dataset.dragging = "true";
  }
  // setPadding stops a running flight, so a sheet that resizes while the map flies to a place waits for the flight to land.
  let waiting = null;
  function makeRoom(apply) {
    if (!map?.isMoving?.()) { waiting = null; apply(); return; }
    if (!waiting) map.once("moveend", () => { const last = waiting; waiting = null; if (enabled) last?.(); });
    waiting = apply;
  }
  let clear = Infinity; // height of the map that no panel covers
  // recentre: only when the reader raises the sheet. A route, an answer or a resize keeps the view it has.
  function snap(next, focus = false, recentre = false) {
    if (!enabled) return;
    const before = state;
    state = wide.matches ? 2 : Math.max(0, Math.min(2, next));
    preview(points()[state]);
    delete side.dataset.dragging;
    side.dataset.snap = ["peek", "half", "full"][state];
    content.inert = state === 0 && !wide.matches;
    side.scrollTop = 0;
    if (state === 0) content.scrollTop = 0; // a place opens at its summary, not wherever the last scroll left the sheet
    handle.setAttribute("aria-label", "Results, " + ["peek", "half height", "full height"][state] +
      (state === 2 ? ". Press to collapse." : ". Press to expand."));
    // Wide: the panel sits at the left, so the map keeps clear of it on the left. Phone: clear of the sheet at the bottom.
    const room = wide.matches
      ? { top: 0, left: Math.round(side.getBoundingClientRect().right) + 12, right: 0, bottom: 0 }
      : { top: Math.round(Math.max($("chips").getBoundingClientRect?.().bottom || 0, $("chip-detail").getBoundingClientRect?.().bottom || 0)) + 8, left: 0, right: 0, bottom: pixels };
    clear = wide.matches ? Infinity : window.innerHeight - room.top - room.bottom;
    // A taller sheet must not cover the picked place: centre it in the part of the map that stays clear.
    const centre = recentre && !wide.matches && state > before && place?.lng != null ? [place.lng, place.lat] : null;
    makeRoom(() => {
      map?.setPadding(room);
      if (centre) map?.easeTo({ center: centre, duration: 250, essential: false });
    });
    if (focus && state > 0) $("tab-chat").focus({ preventScroll: true }); // a place keeps its card in view
  }
  function move(node, parent) { parent.append(node); }
  function select(point) {
    const closing = selected && !point;
    selected = !!point; place = point;
    if (!enabled) return;
    if (closing) chat();
    header.hidden = selected && !wide.matches; // a wide panel keeps its title (the page heading) above the card
    $("peek-hint").hidden = selected;
    $("card-summary").hidden = !selected;
    $("card-close").hidden = !selected;
    snap(0); // A map selection never moves focus or fits the map.
  }
  function enter() {
    enabled = true; header.id = "sheet-header";
    const legend = document.querySelector(".legend"), seg = document.querySelector(".seg");
    const note = $("layer-note").parentNode;
    // Snapshot whole child lists, including whitespace, so adjacent moved siblings restore exactly.
    const nodes = [$("form"), $("selected"), $("card"), seg, $("toggle-3d"), $("price-controls"),
      $("lease-controls"), $("mop-controls"), $("sun-panel"), legend, note, $("building-error"), $("sun-panel-limits"),
      header, $("card-summary"), $("card-close"), ...side.children];
    slots = [...new Set(nodes.map((node) => node.parentNode))].map((parent) => [parent, [...parent.childNodes]]);
    peek = document.createElement("div"); peek.id = "sheet-peek";
    content = document.createElement("div"); content.id = "sheet-content";
    handle = document.createElement("button"); handle.id = "sheet-handle"; handle.type = "button";
    handle.setAttribute("aria-controls", "sheet-content");
    side.setAttribute("role", "region"); side.setAttribute("aria-label", "Results");
    // The summary stays above the inert fold; all disclosures share one scrolling content area.
    move(handle, peek); move(header, peek); move($("card-close"), peek);
    move($("card-summary"), peek); move(legend, peek);
    move($("card"), content);
    for (const node of [...side.children]) if (node !== content && node !== $("sheet-notes")) move(node, content);
    move($("sheet-notes"), content); // the long notes come last, below the chat and the card
    side.append(peek, content);
    $("peek-hint").textContent = ""; // the search field already shows this hint
    move($("form"), $("topbar")); move($("selected"), $("topbar"));
    move(seg, $("chips")); move($("toggle-3d"), $("chips"));
    move($("price-controls"), $("chip-detail")); move($("lease-controls"), $("chip-detail")); move($("mop-controls"), $("chip-detail"));
    move($("sun-panel"), $("sun-bar"));
    for (const node of [note, $("building-error"), $("sun-panel-limits")]) move(node, $("sheet-notes"));
    cancelDrag = sheetGestures({ handles: [peek], button: handle, content, active: () => enabled && !wide.matches,
      height: () => pixels, points, snap: (next, focus) => snap(next, focus, true), preview });
    // Selection chips and layer details change height without a window resize.
    observer = new ResizeObserver(() => {
      app.style.setProperty("--topbar-bottom", $("topbar").getBoundingClientRect().bottom + "px");
      app.style.setProperty("--topbar-h", $("topbar").getBoundingClientRect().height + "px"); // a wide panel keeps room for the docked chat box
      app.style.setProperty("--chip-detail-h", $("chip-detail").getBoundingClientRect().height + "px");
      // The map credit sits above the sun bar when it is open.
      app.style.setProperty("--sun-h", ($("sun-panel").hidden ? 0 : $("sun-bar").getBoundingClientRect().height + 8) + "px");
      // A question box that grows as you type pushes the sheet down, so the text never slides under it.
      if (!side.dataset.dragging && points()[state] !== pixels) snap(state);
    });
    observer.observe($("topbar")); observer.observe($("chip-detail")); observer.observe($("sun-bar")); observer.observe(peek);
    app.style.setProperty("--kb", keyboard() + "px");
    select(selected);
  }
  function leave() {
    enabled = false; cancelDrag(); observer.disconnect();
    // append moves existing nodes back; no clone, rebuild or listener replacement.
    for (const [parent, children] of slots) parent.append(...children);
    peek.remove(); content.remove();
    for (const id of ["card-summary", "card-close", "sheet-header", "peek-hint"]) $(id).hidden = false;
    $("peek-hint").textContent = "";
    header.removeAttribute("id");
    side.removeAttribute("role"); side.removeAttribute("aria-label");
    delete side.dataset.snap; delete side.dataset.dragging;
    for (const name of ["--sheet-h", "--kb", "--topbar-bottom", "--topbar-h", "--chip-detail-h", "--sun-h"]) app.style.removeProperty(name);
    map?.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
  }
  function layout() { if (mobile.matches && !enabled) enter(); else if (!mobile.matches && enabled) leave(); }
  mobile.addEventListener("change", layout);
  wide.addEventListener("change", () => { if (enabled) { header.hidden = selected && !wide.matches; snap(wide.matches ? 2 : 1); } }); // leaving the panel opens the phone sheet half way
  window.addEventListener("resize", () => { if (enabled) snap(state); });
  window.visualViewport?.addEventListener("resize", () => {
    if (!enabled) return;
    app.style.setProperty("--kb", keyboard() + "px"); snap(state);
  });
  $("topbar").addEventListener("click", (event) => {
    if (!enabled || !$("form").contains(event.target) || $("preferences-button").contains(event.target)) return;
    chat(); snap(2); $("tab-chat").scrollIntoView?.({ block: "start" }); $("question").focus();
  });
  side.addEventListener("keydown", (event) => {
    if (!enabled) return;
    const fromHandle = event.target === handle;
    if (event.key === "Escape" && state > 0 && !wide.matches) { event.preventDefault(); snap(state - 1); }
    else if (event.key === "Escape" && wide.matches && selected) { event.preventDefault(); $("card-close").click(); } // a wide panel has no steps: Esc closes the card
    else if (fromHandle && ["ArrowUp", "ArrowDown", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      snap(event.key === "ArrowDown" ? state - 1 : event.key === "ArrowUp" ? state + 1 : (state + 1) % 3, false, true);
    }
  });
  // Content is inert at peek, so only the peek area can take focus; keyboard entry from outside raises it.
  // A mouse or touch press also focuses the handle, so skip that and let the click step the sheet.
  let pressing = false;
  side.addEventListener("pointerdown", () => { pressing = true; }, true);
  for (const type of ["pointerup", "pointercancel"]) side.addEventListener(type, () => { pressing = false; }, true);
  side.addEventListener("focusin", (event) => {
    if (enabled && state === 0 && !pressing && peek.contains(event.target) && !side.contains(event.relatedTarget)) snap(1, false, true);
  });
  // Escape in the search bar steps the sheet down too.
  $("topbar").addEventListener("keydown", (event) => {
    if (enabled && event.key === "Escape" && state > 0 && !wide.matches) { event.preventDefault(); snap(state - 1); }
    else if (enabled && event.key === "Escape" && wide.matches && selected) { event.preventDefault(); $("card-close").click(); }
  });
  layout();
  return {
    select,
    section: () => { if (enabled && state < 1) snap(1, false, true); },
    // A route needs the map: show it above a half-height sheet, not behind a full one.
    route: () => { if (enabled && state !== 1) snap(1); },
    answer: () => { if (enabled) { chat(); snap(1); } },
    setMap(value) { map = value; if (enabled) snap(state); },
    // setPadding in snap() already clears the panels. Above a half sheet the clear strip is low, so a full gap would leave no room to fit into.
    padding: (gap) => Math.min(gap, Math.max(12, Math.round(clear / 5))),
  };
}
