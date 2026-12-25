// Plain words for the tool steps, and a readable list of a result's main facts. The raw result stays one click away.
const STEPS = {
  price_stats: "Resale price summary", find_sales: "Recorded sales", compare_price: "Price comparison", can_buy_resale: "Resale eligibility check",
  cpf_housing_grant: "CPF Housing Grant", ehg_amount: "Enhanced CPF Housing Grant", phg_amount: "Proximity Housing Grant", max_loan: "HDB loan limit",
  resolve_place: "Place lookup", nearest_places: "Nearest places", calculate: "Calculation", list_bto_projects: "BTO launches",
  bto_nearby: "Places near a BTO site", bto_history: "Past BTO launches and resales", rail_plans: "Planned MRT lines",
  can_apply_bto: "BTO eligibility check", bto_scenario: "BTO loan figures", bto_ehg_amount: "Enhanced CPF Housing Grant (BTO)", policy_explain: "HDB policy pages",
};
const sentence = (key) => { const text = key.replace(/_/g, " "); return text[0].toUpperCase() + text.slice(1); };
export const stepName = (tool) => STEPS[tool] || sentence(tool);

const MONEY = /price|amount|grant|loan|income|cost|instalment|payment|mean|median|percentile|(?:^|_)p\d+$|^min$|^max$|^launch_(low|high)$/;
const NON_MONEY = /^n_|(?:^|_)(count|sales|year|years|month|months|storey|storeys|pct|ratio|rate|ltv)(?:_|$)/;
function show(key, value) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  // The field's unit decides currency; zero and negative amounts are still money.
  if (typeof value === "number") return (MONEY.test(key) && !NON_MONEY.test(key) ? "$" : "")
    + (/year|month/.test(key) ? String(value) : value.toLocaleString("en-SG", { maximumSignificantDigits: 21 }));
  return value;
}
// Top-level plain values only; lists and nested parts are in the full result.
export function facts(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return [];
  return Object.entries(result).filter(([key, v]) => ["string", "number", "boolean"].includes(typeof v) && v !== "" && String(v).length <= 80
    && !/^(source|as_of|scope|status)$|_id$/.test(key)).slice(0, 10).map(([key, v]) => [sentence(key), show(key, v)]);
}
export function factList(result) {
  const list = document.createElement("dl"); list.className = "facts";
  for (const [name, value] of facts(result)) {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = name; dd.textContent = value; list.append(dt, dd);
  }
  return list;
}
