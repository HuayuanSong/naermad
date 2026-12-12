import { MAX_CATEGORY_LENGTH } from "../generation/ingredients.js";

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dlat = (b.lat - a.lat) * rad;
  const dlon = (b.lon - a.lon) * rad;
  const s =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
  return (
    6371.0088 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(Math.max(0, 1 - s)))
  );
}

const numeric = (v) => typeof v === "number" && Number.isFinite(v);
export function normalizeOffer(raw, storeId, _index, now = Date.now()) {
  const o = raw?.offer,
    p = raw?.product;
  if (!o || !p || typeof p.description !== "string" || !p.description.trim())
    return null;
  if (
    o.currency !== "DKK" ||
    !numeric(o.newPrice) ||
    o.newPrice < 0 ||
    !numeric(o.originalPrice) ||
    o.originalPrice <= o.newPrice
  )
    return null;
  if (o.stock != null && (!numeric(o.stock) || o.stock <= 0)) return null;
  if (typeof o.startTime !== "string" || typeof o.endTime !== "string")
    return null;
  const start = Date.parse(o.startTime),
    end = Date.parse(o.endTime);
  // Unknown validity is not sufficient evidence for an active offer.
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start > now ||
    end <= now
  )
    return null;
  const name = p.description.trim().slice(0, 240);
  const category = [p.categories?.en, p.categories?.da].find(
    (value) => typeof value === "string" && value.trim(),
  );
  return {
    // A new price or a different response order can still describe the same lot.
    id: JSON.stringify([
      storeId,
      o.ean || p.ean || "",
      name,
      start,
      end,
      o.stockUnit,
    ]),
    name,
    ...(category && {
      category: category
        .trim()
        .replace(/\s+/gu, " ")
        .slice(-MAX_CATEGORY_LENGTH),
    }),
    price: o.newPrice,
    originalPrice: o.originalPrice,
    discount: Math.round((1 - o.newPrice / o.originalPrice) * 100),
    stock: numeric(o.stock) ? o.stock : null,
    unit: ["each", "kg"].includes(o.stockUnit) ? o.stockUnit : null,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    updatedAt: Number.isFinite(Date.parse(o.lastUpdate))
      ? new Date(o.lastUpdate).toISOString()
      : null,
  };
}

export function normalizeStores(raw, origin, radius, now = Date.now()) {
  // An upstream format change must not replace good stock with an empty list.
  if (
    !Array.isArray(raw) ||
    raw.some((row) => !row?.store?.id || !Array.isArray(row.clearances))
  )
    throw new Error(
      "Salling returnerede et ukendt dataformat. Prøv igen senere.",
    );
  const seen = new Set();
  return raw
    .flatMap((row) => {
      const s = row.store;
      const storeId = String(s.id);
      if (
        seen.has(storeId) ||
        !Array.isArray(s.coordinates) ||
        s.coordinates.length < 2 ||
        !s.coordinates.every(numeric)
      )
        return [];
      if (
        String(s.address?.country).toUpperCase() !== "DK" ||
        !["netto", "foetex", "bilka"].includes(s.brand)
      )
        return [];
      const [lon, lat] = s.coordinates;
      if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return [];
      const distance = distanceKm(origin, { lat, lon });
      if (distance > radius) return [];
      seen.add(storeId);
      const pricesByLot = new Map();
      const offers = row.clearances.flatMap((item, i) => {
        const offer = normalizeOffer(item, storeId, i, now);
        if (!offer) return [];
        const prices = pricesByLot.get(offer.id) ?? new Set();
        if (prices.has(offer.price)) return [];
        prices.add(offer.price);
        pricesByLot.set(offer.id, prices);
        return [offer];
      });
      for (const offer of offers) {
        if (pricesByLot.get(offer.id).size > 1)
          offer.id = JSON.stringify([offer.id, offer.price]);
      }
      return [
        {
          id: storeId,
          name: String(s.name || "Butik"),
          brand: s.brand,
          lat,
          lon,
          distance,
          address: [s.address?.street, s.address?.zip, s.address?.city]
            .filter(Boolean)
            .join(", "),
          offers,
          hours: Array.isArray(s.hours)
            ? s.hours.filter((h) => h?.type === "store")
            : [],
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance);
}

const moneyFormatters = {};
const timeFormatters = {};
for (const [language, locale] of [
  ["da", "da-DK"],
  ["en", "en-GB"],
]) {
  moneyFormatters[language] = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "DKK",
    maximumFractionDigits: 2,
  });
  timeFormatters[language] = new Intl.DateTimeFormat(locale, {
    timeZone: "Europe/Copenhagen",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function formatMoney(value, language = "da") {
  return moneyFormatters[language === "en" ? "en" : "da"].format(value);
}
export function formatTime(value, language = "da") {
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  if (value == null || !Number.isFinite(timestamp))
    return language === "en" ? "unknown" : "ukendt";
  return timeFormatters[language === "en" ? "en" : "da"].format(timestamp);
}
