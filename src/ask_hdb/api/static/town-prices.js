// At island zoom, 9,000 dots say little. One median per town reads at a glance; a press zooms into that town.
const NEAR = 12.3; // from here on the blocks themselves are readable
const short = (n) => n >= 1e6 ? "$" + (n / 1e6).toFixed(2) + "m" : "$" + Math.round(n / 1000) + "k";
export function initTownPrices(map, Marker) {
  const tall = globalThis.matchMedia?.("(pointer: coarse)").matches ? 44 : 28; // a fingertip needs more room between labels
  let markers = [], towns = [];
  const visible = () => {
    const on = towns.length > 0 && map.getZoom() < NEAR;
    // Towns with the most sales come first; a label that would cover an earlier one waits for a closer zoom.
    const taken = [];
    markers.forEach((m, i) => {
      const at = on && map.project([towns[i].lng, towns[i].lat]);
      const free = on && taken.every((t) => Math.abs(t.x - at.x) > 58 || Math.abs(t.y - at.y) > tall);
      if (free) taken.push(at);
      m.getElement().hidden = !free;
    });
    return on;
  };
  map.on("zoom", visible);
  return (data, unit) => {
    markers.forEach((m) => m.remove());
    towns = [...(data?.towns || [])].sort((a, b) => b.sales - a.sales);
    markers = towns.map((town) => {
      const button = document.createElement("button"), value = town[unit];
      const text = unit === "total" ? short(value) : "$" + Math.round(value).toLocaleString("en-SG");
      button.type = "button"; button.className = "town-price"; button.textContent = text;
      button.title = town.label + ": median of " + town.sales.toLocaleString("en-SG") + " sales";
      button.setAttribute("aria-label", button.title + ", " + text + ". Zoom to this town.");
      button.addEventListener("click", (e) => { e.stopPropagation(); map.flyTo({ center: [town.lng, town.lat], zoom: 13.6, essential: false }); });
      return new Marker({ element: button }).setLngLat([town.lng, town.lat]).addTo(map);
    });
    visible();
  };
}
