// The summary and every disclosure reuse server facts. No prices or leases are inferred here.
import { clearBuildingCard, showBuildingFacts, openBuildingSun } from "./building-card.js";
import { initCardMap } from "./card-map.js";
import { initAmenityCard } from "./amenity-card.js";
import { renderHistory } from "./history.js";
import { renderPriceCheck } from "./price-check.js";
const $ = (id) => document.getElementById(id);
const SECTIONS = [["Prices", "card-prices"], ["Lease", "card-lease"], ["Floor plans and Street View", "card-plans"], ["More information", "card-more"], ["Sun and facing", "card-facing"],
  ["Schools", "schools"], ["Nearby", "card-nearby"]];
const QUESTIONS = {
  block: [["Ask about schools", "What are the 3 nearest primary schools to this block?"],
    ["Ask about prices", "What were the recent resale prices here?"]],
  bto: [["Ask about MRT", "What are the 3 nearest MRT stations to this project?"],
    ["Ask about prices", "What are the launch prices of this project?"]],
};
function line(id, text, tag = "p") {
  const node = document.createElement(tag); node.textContent = text; $(id).appendChild(node);
  return node;
}
function headline(text, source) {
  const li = line("card-facts", text, "li"), note = document.createElement("small");
  note.textContent = source; li.appendChild(note);
}
function metadata(id, data) {
  // Endpoint provenance lives at the top level; do not scan every block's metrics row.
  if (!data || typeof data !== "object") return;
  if (typeof data.source === "string") line(id, "Source: " + data.source);
  if (data.as_of) line(id, "As of " + data.as_of);
}
async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("Details could not be loaded.");
  return response.json();
}

export function initCard({ mapLayer, metrics, ask, areaUnit = () => "sqm", onSelect = () => {}, onSection = () => {}, onRoute = onSection }) {
  const map = initCardMap(mapLayer);
  const amenities = initAmenityCard({ mapLayer, onRoute: () => onRoute() });
  let cardRequest = 0, current = null, facts = null;
  let sectionRequest = 0, renderedMetrics = null;
  function refreshMetrics() {
    if (!current || !facts) return;
    const { flat, data } = metrics();
    if (renderedMetrics?.flat === flat && renderedMetrics.data === data) return;
    // Budget and map-layer changes reuse these facts. Leave the live summary untouched.
    renderedMetrics = { flat, data };
    $("card-facts").replaceChildren();
    $("metrics-limits").replaceChildren();
    $("metric-prices").replaceChildren(); $("metric-lease").replaceChildren();
    if (current.kind !== "block") {
      const source = current.kind === "bto" ? "BTO project data" : "Place data · straight-line counts";
      // The subtitle already names the kind of place, so a tile must not repeat it.
      facts.facts.slice(0, 2).filter((fact) => fact !== $("card-subtitle").textContent).forEach((fact) => headline(fact, source));
      return;
    }
    const row = data?.blocks[current.id];
    if (row) {
      if (row[0] != null) {
        const price = flat + " median, last " + data.window_months + " months: $" + Math.round(row[0]).toLocaleString("en-SG") + " from " + row[1] + " sales";
        headline(price, "HDB resale data (data.gov.sg) · not a valuation");
        line("metric-prices", price);
      } else line("metric-prices", flat + ": " + row[1] + " sale(s) in " + data.window_months + " months, too few for a median");
      if (row[2] != null && row[2] >= 0) {
        const lease = "Remaining lease: about " + row[2] + " years";
        headline(lease, "HDB resale data (data.gov.sg) · whole years"); line("metric-lease", lease);
      }
      data.limits.forEach((text) => line("metrics-limits", text)); metadata("metrics-limits", data);
    }
    if (row?.[2] == null || row[2] < 0) {
      const lease = facts.facts.find((fact) => fact.startsWith("Lease started:"));
      if (lease) headline(lease, "HDB resale data (data.gov.sg)"); // Keep the server's wording, not an estimated lease.
    }
    if (facts.facing_label) headline(facts.facing_label, "Building footprint · approximate, per block; not per unit");
  }
  function list(items) { return Object.entries(items).map(([label, count]) => label + " " + count.toLocaleString("en-SG")).join(", "); }
  function range(low, high, unit) { return low === high ? low.toLocaleString("en-SG") + " " + unit : low.toLocaleString("en-SG") + "–" + high.toLocaleString("en-SG") + " " + unit; }
  // Block facts are HDB's own; recorded flat models and sizes come from resales. Text only, from the server's numbers.
  function renderMore(info) {
    if (!info) { line("more-facts", "No further block information is available.", "li"); return; }
    const o = info.official;
    if (o) {
      if (o.completed) line("more-facts", "Completed: " + o.completed, "li");
      if (o.top_floor) line("more-facts", "Top floor: " + o.top_floor, "li");
      if (o.dwellings != null) line("more-facts", "Dwellings in the block: " + o.dwellings.toLocaleString("en-SG"), "li");
      if (Object.keys(o.sold).length) line("more-facts", "Sold flats: " + list(o.sold), "li");
      if (Object.keys(o.rental).length) line("more-facts", "Rental flats: " + list(o.rental), "li");
      if (o.also.length) line("more-facts", "Also in the block: " + o.also.join(", "), "li");
    }
    $("more-observed-title").hidden = !info.observed.length;
    if (info.observed_period) $("more-observed-title").textContent = "Recorded flat models and sizes (resales " + info.observed_period + ")";
    refreshAreas();
    info.limits.forEach((text) => line("more-limits", text));
    line("more-limits", "Source: " + info.source);
  }
  let sales = null; // the open block's sales history view
  function refreshAreas() {
    sales?.refresh();
    $("more-observed").replaceChildren();
    for (const item of facts?.more_info?.observed || []) {
      const areas = [range(...item.area_sqm, "sqm"), range(...item.area_sqft, "sq ft")];
      if (areaUnit() === "sqft") areas.reverse();
      line("more-observed", item.flat_type + " · " + item.flat_model + ": " + item.sales + " sale" + (item.sales === 1 ? "" : "s") + ", "
        + areas[0] + " (" + areas[1] + ")", "li");
    }
  }
  function render(data, point) {
    facts = data;
    const town = point.kind === "block" && data.facts.find((fact) => fact.startsWith("Town:"));
    $("card-subtitle").textContent = town || { block: "HDB block", bto: "BTO · approximate site", mrt: "MRT station",
      lrt: "LRT station", primary_school: "Primary school" }[point.kind];
    for (const [index, fact] of data.facts.entries()) {
      if (point.kind !== "block" && index < 2 || fact === town) continue;
      const target = point.kind !== "block" ? "nearby-facts" : fact.startsWith("Lease started:") || fact.startsWith("MOP") ? "lease-facts"
        : fact.startsWith("Nearest") ? "nearby-facts" : "price-facts";
      line(target, fact, "li");
    }
    data.limits.forEach((text) => line("card-limits", text)); metadata("card-limits", data);
    if (point.kind === "block") renderMore(data.more_info);
    if (point.kind === "block") facts.facing_label = showBuildingFacts(data, point);
    refreshMetrics();
  }
  function renderSchools(data) {
    $("schools-list").replaceChildren();
    for (const school of data.schools) {
      const li = line("schools-list", "", "li"), button = document.createElement("button");
      button.textContent = school.label;
      button.onclick = () => mapLayer.fly([school.lng, school.lat, school.lng, school.lat]);
      const distance = document.createElement("span");
      distance.textContent = " – " + school.km.toFixed(2) + " km (" + school.band + "; approximate)";
      li.append(button, distance);
    }
    const inside = data.schools.filter((s) => s.band !== "borderline").length;
    $("schools-summary").textContent = "Primary schools within 2 km: " + inside +
      (data.schools.length > inside ? " (+" + (data.schools.length - inside) + " borderline)" : "");
  }
  function reset() {
    cardRequest++; sectionRequest++; clearBuildingCard(); current = null; facts = null; sales = null;
    renderedMetrics = null; // A new selection needs its own summary even with cached metrics.
    for (const id of ["card-facts", "card-actions", "card-limits", "card-sections", "price-facts", "lease-facts",
      "nearby-facts", "metric-prices", "metric-lease", "metrics-limits", "schools-list", "schools-limits", "more-facts", "more-observed", "more-limits", "block-history", "price-check"]) $(id).replaceChildren();
    $("more-observed-title").hidden = true;
    SECTIONS.forEach(([, id]) => { $(id).hidden = true; });
    $("schools-summary").textContent = "Primary schools within 2 km";
    $("card-about").open = false;
  }
  async function select(point) {
    reset(); const mine = cardRequest, stamp = map.select(point), sectionMine = sectionRequest;
    amenities.select(point);
    $("card").hidden = !point;
    onSelect(point);
    $("card").scrollTop = 0; // A new place always opens at its summary, not the previous detail.
    if (!point) return;
    current = point;
    // Google's documented Maps URLs format; the viewer opens the panorama nearest this point.
    $("streetview-link").href = Number.isFinite(point.lat) && Number.isFinite(point.lng)
      ? "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=" + encodeURIComponent(point.lat + "," + point.lng)
      : "https://www.google.com/maps"; // no coordinates: plain Maps, never a broken viewpoint
    $("card-title").textContent = point.label.replace(/ \((MRT|LRT|primary school)\)$/, ""); $("card-subtitle").textContent = "Loading details…";
    const path = encodeURIComponent(point.kind) + "/" + encodeURIComponent(point.id);
    let schoolData;
    const schools = () => schoolData ||= get("/schools/" + path).then((data) => {
      if (mine !== cardRequest) return;
      $("schools-limits").textContent = data.limits.join(" ");
      metadata("schools-limits", data);
      return data;
    });
    // Blocks need the same school response immediately for their default map rings.
    if (point.kind === "block") schools().then((data) => {
      if (mine === cardRequest && data) map.schools(point, data.schools, stamp);
    }).catch(() => {}); // The list is an extra; the card still works without it.
    const ready = get("/card/" + path).then((data) => {
      if (mine !== cardRequest) return; // the visitor clicked something else meanwhile
      render(data, point);
    }).catch(() => {
      if (mine === cardRequest) {
        $("card-subtitle").textContent = "Details unavailable";
        $("card-limits").textContent = "No details could be loaded for this place.";
      }
    });
    const chips = [];
    for (const [label, id] of SECTIONS) {
      if (point.kind !== "block" && !["schools", "card-nearby"].includes(id)) continue;
      const button = line("card-sections", label, "button"); button.className = "secondary";
      button.setAttribute("aria-controls", id); button.setAttribute("aria-expanded", "false");
      let loaded = false;
      chips.push({ button, id });
      button.onclick = async () => {
        if (sectionMine !== sectionRequest) return;
        const opening = $(id).hidden;
        chips.forEach((chip) => {
          const open = opening && chip.id === id;
          $(chip.id).hidden = !open; chip.button.setAttribute("aria-expanded", String(open));
          chip.button.classList.toggle("on", open);
        });
        if (opening) onSection();
        if (!opening || loaded) return;
        loaded = true; // Also deduplicates opens while a request is still pending.
        await ready;
        if (sectionMine !== sectionRequest || mine !== cardRequest) return;
        if (id === "card-facing") await openBuildingSun(point);
        if (id === "card-nearby") await map.nearby();
        if (id === "card-prices") {
          try {
            const data = await get("/history/" + path);
            if (sectionMine === sectionRequest && mine === cardRequest) {
              if (!window.DEMO) renderPriceCheck($("price-check"), point.id, data.sales); // the static demo has no server to compare with
              sales = renderHistory($("block-history"), data, { areaUnit });
            }
          } catch (error) {
            loaded = false; // opening the section again retries
            if (sectionMine === sectionRequest) $("block-history").textContent = "The sales history could not be loaded.";
          }
        }
        if (id === "schools") {
          try {
            const data = await schools();
            if (sectionMine !== sectionRequest || mine !== cardRequest) return;
            renderSchools(data);
          } catch (error) {
            if (sectionMine === sectionRequest) $("schools-summary").textContent = "Schools could not be loaded.";
          }
        }
      };
    }
    for (const [label, question] of QUESTIONS[point.kind] || []) {
      const button = line("card-actions", label, "button"); button.className = "secondary";
      button.onclick = () => ask(question);
    }
    return ready;
  }
  $("card-close").onclick = () => { cardRequest++; sectionRequest++; clearBuildingCard(); $("card").hidden = true; onSelect(null); };
  return { select, refreshMetrics, refreshAreas, chatHighlight: map.chatHighlight };
}
