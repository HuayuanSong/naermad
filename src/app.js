import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "leaflet/dist/leaflet.css";
import "./style.css";
import { escapeHtml } from "./html.js";
import { recipeCost } from "./costs.js";
import {
  costSummary,
  costBreakdown,
  costText,
  ideaCostSummary,
  costLineTotal,
  costLineNote,
  costLineEquation,
  offerPrice,
} from "./cost-view.js";
import { createApi } from "./api.js";
import { DEMO_ORIGIN, demoData } from "./demo.js";
import {
  normalizeStores,
  formatMoney as money,
  formatTime as time,
} from "./model.js";
import {
  t,
  getLanguage,
  getLocale,
  setLanguage,
  errorText,
  bindStaticTranslations,
} from "./i18n.js";
const formatMoney = (value) => money(value, getLanguage());
const formatTime = (value) => time(value, getLanguage());
import {
  MAX_PRODUCTS,
  generationInput,
  requestRecipe,
  ideaCandidates,
  emptyIdeasMessage,
  ideasInput,
  recipeFromIdea,
  ideasEndpoint,
} from "./generation.js";
import { validateIdeas } from "../generation/ideas.js";
import { validateRecipe } from "../generation/contract.js";
import {
  VEGETARIAN_CONFLICT,
  vegetarianConflict,
} from "../generation/ingredients.js";

const $ = (selector) => document.querySelector(selector);
const paths = {
  pin: "M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  search: "m21 21-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  arrow: "M4 12h16 m-6-6 6 6-6 6",
  leaf: "M20 3C9 2 3 8 5 15s17 6 15-12Z M5 21 16 10",
  clock: "M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  check: "m5 12 4 4L19 6",
  plus: "M12 5v14 M5 12h14",
  bag: "M5 7h14l2 15H3L5 7Z M8 8V6a4 4 0 0 1 8 0v2",
  locate:
    "M12 2v3 m0 14v3 M2 12h3 m14 0h3 M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  close: "m6 6 12 12 M18 6 6 18",
};
const icon = (id, cls = "") =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[id] || paths.leaf}"/></svg>`;
const spinner = '<span class="loading-spinner" aria-hidden="true"></span>';
const brandName = { netto: "Netto", foetex: "føtex", bilka: "Bilka" };
const state = {
  language: getLanguage(),
  ready: false,
  configurationFailed: false,
  config: null,
  api: null,
  demo: true,
  demoInventory: null,
  origin: null,
  stores: [],
  store: null,
  selected: new Set(),
  mode: "manual",
  ideas: null,
  ideasContext: null,
  activeIdea: null,
  generationKind: "recipe",
  radius: 3,
  vegetarian: false,
  maxMinutes: 30,
  servings: 2,
  pantry: true,
  extraPantry: "",
  variant: 0,
  generationId: 0,
  generating: false,
  generationMessage: "",
  generatedRecipe: null,
  recipeContext: null,
  expanded: false,
  fetchId: 0,
  searchId: 0,
  findingPlace: false,
  fetchedAt: null,
  stockRefreshFailed: false,
  retryAt: 0,
  retryMessage: "",
  retryLanguage: null,
  capped: false,
  busy: false,
};
let L,
  map,
  markers,
  originMarker,
  dialogRecipe,
  generationController,
  retryTimer,
  expiryTimer;
let recipeOpener;

$("#app").innerHTML = `
  <header class="site-header wrap">
    <a href="./" class="brand" aria-label="Nærmad, forsiden"><img src="./icon.svg" alt="" width="36" height="36">nærmad<span class="brand-dot">.</span></a>
    <span class="header-caption">Gode råvarer. Nye muligheder.</span>
    <div class="header-actions"><span id="mode-badge" class="status-badge">Indlæser</span><button class="text-button" id="about-button">Om Nærmad ${icon("arrow")}</button><label class="language-picker"><span class="sr-only">Sprog</span><select id="language" aria-label="Sprog"><option value="da" lang="da">Dansk</option><option value="en" lang="en">English</option></select></label></div>
  </header>
  <main class="wrap">
    <section class="hero compact-hero" aria-labelledby="hero-title"><div><div class="eyebrow">FRA BUTIKKENS DATOVARER TIL DIT KØKKEN</div><h1 id="hero-title">Hvad skal vi <em>spise?</em></h1><p>Gode fund i nærheden. Nye idéer til dit køkken.</p></div></section>
    <div id="demo-notice" class="demo-notice" hidden><span><strong>Du ser en demo.</strong> Butikker, varer og priser er fiktive eksempler i Aarhus. Live data kræver tilslutning til Salling.</span><button class="text-button" id="demo-reset">Prøv Aarhus-demoen ${icon("arrow")}</button></div>
    <section class="search-section" aria-label="Find butikker nær dig">
      <form id="search-form" class="search-form"><label class="address-field">${icon("pin")}<span class="sr-only">Adresse, by eller sted i Danmark</span><input id="address" type="search" placeholder="Din adresse, by eller et sted …" autocomplete="off" minlength="3" maxlength="160" required></label><label class="radius-field"><span>Inden for</span><select id="radius" aria-label="Søgeradius"><option value="1">1 km</option><option value="3" selected>3 km</option><option value="5">5 km</option><option value="10">10 km</option></select></label><button class="primary-button" id="search-button" type="submit">${icon("search")} Find butikker</button><button class="location-button" type="button" id="locate" aria-label="Brug min position" title="Brug min position">${icon("locate")}</button></form>
      <div class="search-help">Søg også efter steder som Aarhus H eller Fisketorvet. Adressesøgning via Photon / OpenStreetMap.</div>
      <div id="addresses" class="address-results" hidden></div>
    </section>
    <p id="message" class="message" role="status" aria-live="polite" hidden></p>
    <div class="workspace">
      <aside class="sidebar" aria-label="Butikker og kort"><div class="section-title"><h2>1. Vælg butik</h2><span id="store-count" class="count-badge">0</span></div><button type="button" id="refresh" class="text-button" hidden>Hent igen ↻</button><p id="origin-label" class="muted location-label">Søg efter et sted for at begynde.</p><p id="stock-status" class="stock-note" role="status" hidden></p><details id="map-disclosure" class="map-disclosure"><summary>Vis butikkerne på kortet</summary><div id="map" role="region" aria-label="Kort over butikker i nærheden"></div><div class="distance-note">Afstande er i fugleflugtslinje.</div></details><div id="stores" class="store-list"></div><p id="coverage-note" class="coverage-note">Kun deltagende Netto, føtex og Bilka. En søgning kan vise højst 20 butikker.</p></aside>
      <div class="main-panel"><fieldset class="mode-picker"><legend>2. Find din næste ret</legend><div class="mode-options"><label><input type="radio" name="recipe-mode" value="manual" checked><span><strong>Jeg vælger varerne</strong><small>Lav en opskrift med dine egne fund</small></span></label><label><input type="radio" name="recipe-mode" value="inspire"><span><strong>Lad AI vælge</strong><small>Få retter foreslået fra butikkens udvalg</small></span></label></div></fieldset><section id="offers" aria-labelledby="offers-title"></section><section id="recipes" aria-labelledby="recipes-title"><div class="recipe-heading"><div><h2 id="recipes-title">3. Lav en opskrift</h2><p class="generation-intro">En ny opskrift lavet med netop de varer, du vælger.</p></div></div><div id="selected-products" class="selected-products"></div><div class="filters"><label><span class="sr-only">Antal personer</span><select id="servings"><option value="1">1 person</option><option value="2" selected>2 personer</option><option value="4">4 personer</option><option value="6">6 personer</option></select></label><label><span class="sr-only">Maksimal tilberedningstid</span><select id="max-minutes"><option value="20">Højst 20 min.</option><option value="30" selected>Højst 30 min.</option><option value="45">Højst 45 min.</option><option value="60">Højst 60 min.</option></select></label><label class="check-label"><input id="vegetarian" type="checkbox">Vegetarisk</label></div><details class="pantry-details"><summary>Det har jeg hjemme</summary><label class="pantry check-label"><input type="checkbox" id="pantry" checked> Olie, salt, sort peber og vand</label><label class="extra-pantry-label" for="extra-pantry">Andre basisvarer (valgfrit)</label><input id="extra-pantry" maxlength="400" placeholder="Fx ris, hvidløg, citron"><p>Adskil med komma. Alt andet står som ekstra indkøb.</p></details><div class="generate-actions"><button id="generate" class="primary-button" disabled>Lav en opskrift ${icon("arrow")}</button><button id="cancel-generation" class="text-button" hidden>Annullér</button></div><p id="generation-status" class="generation-status" role="status" aria-live="polite"></p><div id="ideas-list" class="ideas-list" aria-label="Forslag fra butikkens varer"></div><div id="recipe-list" class="recipe-list generated-list"></div></section></div>
    </div>
    <section class="closing-note"><span class="little-leaf">${icon("leaf")}</span><div><h2>En god idé begynder med det, der er.</h2><p>Opskrifterne tager udgangspunkt i dine valgte varer. Resten står på indkøbslisten, så du ved præcis, hvad der mangler.</p></div></section>
  </main>
  <footer class="wrap site-footer"><span class="footer-brand">nærmad.</span><p>Et uafhængigt projekt. Data fra <a href="https://developer.sallinggroup.dev/apireference/food-waste" target="_blank" rel="noreferrer">Salling Group</a> · Kort og adresser © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></p><a href="https://github.com/HuayuanSong/naermad" target="_blank" rel="noreferrer">GitHub ↗</a></footer>
  <dialog id="recipe-dialog" class="recipe-dialog" aria-labelledby="recipe-dialog-title"><button class="dialog-close" aria-label="Luk opskrift">${icon("close")}</button><div id="recipe-detail"></div></dialog>
  <dialog id="about-dialog" class="about-dialog" aria-labelledby="about-title"><button class="dialog-close" aria-label="Luk information">${icon("close")}</button><div class="eyebrow">OM PROJEKTET</div><h2 id="about-title">Gør et godt fund<br>til et godt måltid.</h2><p>Nærmad lader en sprogmodel skrive en ny dansk opskrift med datovarer fra en butik. Vælg selv ingredienser, eller brug “Lad AI vælge” til at få op til tre retter foreslået fra butikkens udvalg. En fuld opskrift skrives først, når du vælger en ret. Der bruges ikke et fast opskriftskatalog.</p><h3>Hvilke tilbud?</h3><p>Sallings Anti Food Waste API viser varer sat ned på grund af kort holdbarhed i deltagende Netto, føtex og Bilka. Det er ikke de almindelige tilbudsaviser. Lagerstatus er vejledende, og varer kan være solgt, når du kommer frem.</p><h3>Opskrifter og ingredienser</h3><p>Tryk på “Lav en opskrift” for at sende de valgte varenavne og eventuelle varekategorier, portionsantal, tidsramme og basisvarer til en sprogmodel. Vi kontrollerer svarformatet og at alle valgte varer er refereret. Det kontrollerer ikke smag eller tilberedningens korrekthed. AI-opskrifter er ikke køkkentestede. Tjek produktets ingredienser, allergener og holdbarhed på emballagen.</p><h3>Data og privatliv</h3><p>En adressesøgning sendes til Photons offentlige søgetjeneste. I live-tilstand sendes den valgte position til Salling. Kortvisninger hentes fra OpenStreetMap. Ved AI-forslag sendes op til 60 forskellige varenavne og deres eventuelle varekategorier fra butikken; ved opskriftsgenerering sendes kun varerne til den valgte ret og dine madvalg til modeltjenesten, ikke din adresse eller position. Appen har ingen analyseværktøjer og gemmer ikke din adresse på en server; søgninger caches kun i hukommelsen, mens siden er åben.</p><p>Geokodning og kort er fælles tjenester uden garanteret oppetid. Salling dokumenterer aktuelt 100 madspildsforespørgsler pr. dag. Vi cacher søgninger i fem minutter og opdaterer kun ved dit valg.</p><p>Dit sprogvalg gemmes kun i denne browser.</p><div class="about-links"><a href="https://developer.sallinggroup.dev/apireference/food-waste" target="_blank" rel="noreferrer">Sallings API ↗</a><a href="https://github.com/HuayuanSong/naermad/blob/main/docs/setup.md#connect-salling" target="_blank" rel="noreferrer">Tilslut live data ↗</a><a href="https://github.com/komoot/photon" target="_blank" rel="noreferrer">Photon ↗</a></div></dialog>
`;

const localizeStatic = bindStaticTranslations(document.body);
const configurationError =
  "Konfigurationen kunne ikke indlæses. Genindlæs siden.";
localizeStatic();
$("#language").value = getLanguage();
busy(false);

function message(text = "", error = false) {
  const el = $("#message");
  el.textContent = errorText(text);
  el.hidden = !text;
  el.classList.toggle("error", error);
}
function busy(value, findingPlace = false) {
  state.findingPlace = findingPlace;
  state.busy = value;
  $("#radius").disabled = value || !state.ready;
  $("#refresh").disabled = value || !state.ready;
  $("#search-button").disabled = value || !state.ready;
  $("#locate").disabled = value || !state.ready;
  $("#search-button").innerHTML = value
    ? t("Søger …")
    : `${icon("search")} ${t("Find butikker")}`;
}
async function openMap() {
  if (!state.ready || !$("#map-disclosure").open) return;
  if (map) {
    map.invalidateSize();
    updateMap(true);
    return;
  }
  try {
    L = (await import("leaflet")).default;
  } catch {
    message(t("Kortet kunne ikke indlæses. Vælg en butik på listen."), true);
    return;
  }
  if (map || !$("#map-disclosure").open) return;
  map = L.map("map", {
    zoomControl: false,
    zoomSnap: 0.1,
    zoomDelta: 0.5,
    scrollWheelZoom: true,
    wheelPxPerZoomLevel: 120,
    attributionControl: true,
  });
  markers = L.layerGroup().addTo(map);
  // Set the actual bounds before attaching the tile layer.
  if (!state.origin) map.setView([56.15, 10.205], 13.5);
  updateMap(true);
  L.control
    .zoom({
      zoomInTitle: getLanguage() === "en" ? "Zoom in" : "Zoom ind",
      zoomOutTitle: getLanguage() === "en" ? "Zoom out" : "Zoom ud",
    })
    .addTo(map);
  L.tileLayer(state.config.tileUrl, {
    maxZoom: 19,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}
function updateMap(fit = false) {
  if (!map || !$("#map-disclosure").open) return;
  if (fit && state.origin) {
    const points = [
      [state.origin.lat, state.origin.lon],
      ...state.stores.map((s) => [s.lat, s.lon]),
    ];
    if (points.length > 1)
      map.fitBounds(points, { padding: [35, 35], maxZoom: 15, animate: false });
    else map.setView(points[0], 13.5, { animate: false });
  }
  markers.clearLayers();
  if (originMarker) map.removeLayer(originMarker);
  if (state.origin)
    originMarker = L.circleMarker([state.origin.lat, state.origin.lon], {
      radius: 7,
      color: "#fff",
      weight: 3,
      fillColor: "#314e74",
      fillOpacity: 1,
    })
      .addTo(map)
      .bindTooltip(t("Dit søgepunkt"));
  state.stores.forEach((store, index) => {
    const marker = L.marker([store.lat, store.lon], {
      title: store.name,
      keyboard: true,
      icon: L.divIcon({
        className: "store-pin",
        html: `<span class="${store.id === state.store?.id ? "active" : ""}">${index + 1}</span>`,
        iconSize: [32, 39],
        iconAnchor: [16, 39],
      }),
    }).addTo(markers);
    const tip = document.createElement("span");
    tip.textContent = store.name;
    const pin = marker.getElement();
    pin.dataset.pin = store.id;
    pin.setAttribute("aria-label", store.name);
    pin.setAttribute("aria-pressed", String(store.id === state.store?.id));
    pin.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectStore(store.id);
      }
    });
    marker.bindTooltip(tip);
    marker.on("click", () => selectStore(store.id));
  });
}
function renderStores() {
  const focusedStore = document.activeElement?.dataset.store;
  $("#refresh").hidden = state.demo || !state.origin;
  const status = $("#stock-status");
  status.hidden = !state.stockRefreshFailed;
  status.textContent = state.stockRefreshFailed
    ? t(
        "Lageret kunne ikke opdateres. Viser oplysninger hentet {time} for {place}.",
        {
          time: formatTime(state.store?.fetchedAt ?? state.fetchedAt),
          place: t(state.origin.label),
        },
      )
    : "";
  $("#store-count").textContent = state.stores.length;
  $("#origin-label").textContent =
    t(state.origin?.label || "") || t("Søg efter et sted for at begynde.");
  $("#stores").innerHTML = state.stores.length
    ? state.stores
        .map(
          (s, index) =>
            `<button class="store-card ${state.store?.id === s.id ? "active" : ""}" data-store="${escapeHtml(s.id)}" aria-pressed="${state.store?.id === s.id}"><div class="store-top"><span class="brand-label ${escapeHtml(s.brand)}">${escapeHtml(brandName[s.brand])}${state.demo ? " · demo" : ""}</span><span>${s.distance < 1 ? `${Math.round(s.distance * 1000)} m` : `${s.distance.toLocaleString(getLocale(), { maximumFractionDigits: 1 })} km`}</span></div><strong><span class="store-number">${index + 1}.</span> ${escapeHtml(s.name)}</strong><span class="store-address">${escapeHtml(s.address)}</span><span class="store-bottom">${s.offers.length} ${t("datovarer")} ${state.store?.id === s.id ? `${icon("check")} ${t("Valgt")}` : icon("arrow")}</span></button>`,
        )
        .join("")
    : `<div class="empty small">${state.origin ? t("Ingen butikker at vise her.") : t("Din næste gode råvare er måske lige om hjørnet.")}</div>`;
  $("#coverage-note").textContent = state.demo
    ? t(
        "Demobutikkerne er fiktive. De ligger kun i Aarhus; søgninger flytter dem ikke.",
      )
    : state.capped
      ? t(
          "API’et returnerede 20 butikker. Der kan være flere i området; prøv en mindre radius.",
        )
      : t(
          "Kun deltagende Netto, føtex og Bilka. Salling returnerer højst 20 butikker, så listen er ikke nødvendigvis komplet.",
        );
  if (focusedStore)
    document
      .querySelector('[data-store="' + CSS.escape(focusedStore) + '"]')
      ?.focus({ preventScroll: true });
}
function selectStore(id) {
  if (id && state.store?.id === id) return;
  state.store = state.stores.find((s) => s.id === id) || null;
  state.selected = new Set();
  invalidateGeneration();
  state.expanded = false;
  renderStores();
  renderOffers();
  renderRecipes();
  // Keep the focused Leaflet marker in place while changing the selection.
  for (const pin of document.querySelectorAll(".store-pin")) {
    const active = pin.dataset.pin === id;
    pin.setAttribute("aria-pressed", String(active));
    pin.firstElementChild.classList.toggle("active", active);
  }
}
function cancelPendingGeneration() {
  generationController?.abort();
  state.generationId++;
  state.generating = false;
  state.activeIdea = null;
}
function invalidateGeneration() {
  cancelPendingGeneration();
  state.generatedRecipe = null;
  state.recipeContext = null;
  state.ideas = null;
  state.ideasContext = null;
  state.generationMessage = "";
  state.variant = 0;
  recipeOpener = null;
  dialogRecipe = null;
  if ($("#recipe-dialog").open) $("#recipe-dialog").close();
}
function selectedOffers() {
  return (state.store?.offers || []).filter(
    (o) => state.selected.has(o.id) && Date.parse(o.endsAt) > Date.now(),
  );
}
function renderOffers() {
  const s = state.store;
  if (!s) {
    $("#offers").innerHTML =
      `<div class="empty start-state"><h2 id="offers-title">${t("Vælg dine varer")}</h2><p>${t("Vælg først en butik i listen.")}</p>${state.demo ? `<button class="primary-button" data-reset>${t("Prøv Aarhus-demoen")}</button>` : ""}</div>`;
    return;
  }
  const offers = state.expanded ? s.offers : s.offers.slice(0, 9);
  $("#offers").innerHTML =
    `<div class="offer-header"><div><div class="eyebrow">${state.demo ? "DEMO · " : ""}${escapeHtml(s.name)}</div><h2 id="offers-title">${t("Vælg dine varer")}</h2><p>${t("Vælg 1–6 varer, du vil bruge sammen. Du bestemmer.")}</p></div></div><div class="selection-heading"><span><strong>${state.selected.size}</strong> ${t("varer valgt ·")} ${s.offers.length} ${t("datovarer i butikken")}</span>${state.selected.size ? `<button id="clear-selection" class="text-button">${t("Ryd valg")}</button>` : ""}</div><div class="offer-grid">${offers.map((o) => `<article class="offer-card ${state.selected.has(o.id) ? "selected" : ""}"><button class="offer-toggle" data-offer="${escapeHtml(o.id)}" aria-pressed="${state.selected.has(o.id)}" aria-label="${state.selected.has(o.id) ? t("Fravælg") : t("Vælg")} ${escapeHtml(o.name)}"><div class="offer-card-top"><span class="discount">−${o.discount}%</span><span class="selection-icon">${icon(state.selected.has(o.id) ? "check" : "plus")}</span></div><h3>${escapeHtml(o.name)}</h3><div class="prices"><strong>${formatMoney(o.price)}</strong><s>${formatMoney(o.originalPrice)}</s></div><div class="unit-note">${o.unit === "kg" ? t("Pr. kg") : o.unit === "each" ? t("Pr. salgsenhed") : t("Prisenhed ikke oplyst")}</div></button><details class="offer-meta"><summary>${t("Pris og gyldighed")}</summary><p>${t("Tilbud til")} ${formatTime(o.endsAt)}. ${o.stock === null ? t("Lager ukendt.") : `${t("Vejledende lager:")} ${o.stock} ${o.unit === "kg" ? "kg" : o.unit === "each" ? t("stk.") : t("enheder")}.`} ${state.demo ? t("Eksempeldata.") : `${t("Hentet")} ${formatTime(s.fetchedAt ?? state.fetchedAt)}.`}</p></details></article>`).join("")}</div>${s.offers.length > 9 ? `<button class="show-more" id="show-more">${state.expanded ? t("Vis færre varer") : t("Se alle {count} varer", { count: s.offers.length })} ↓</button>` : ""}${!s.offers.length ? `<div class="empty">${t("Ingen aktive datovarer i svaret. Prøv en anden butik.")}</div>` : ""}<p class="stock-note">${t("Varer kan være udsolgt ved ankomst. Priserne gælder varerne, ikke hele opskriften.")}</p>`;
}
function generationButtonLabel() {
  if (state.generating) {
    if (state.generationKind === "ideas") return t("Finder på retter …");
    return t("Skriver din opskrift …");
  }
  if (state.mode !== "inspire") return t("Lav en opskrift");
  if (state.ideas) return t("Få nye forslag");
  return t("Foreslå retter");
}
function generationStatusText() {
  if (state.generating) {
    if (state.generationKind === "ideas")
      return t(
        "AI finder råvarer, der passer sammen, og skriver forslag til dig.",
      );
    return t("Modellen skriver mængder og fremgangsmåde til din ret.");
  }
  if (coolingDown()) {
    const wait = t("Du kan prøve igen {time}.", {
      time: formatTime(state.retryAt),
    });
    return state.retryLanguage === getLanguage()
      ? `${state.retryMessage} ${wait}`
      : wait;
  }
  const error = errorText(state.generationMessage);
  if (error) return error;
  if (!state.config?.recipeEndpoint)
    return t("Modellen er endnu ikke tilsluttet i denne forhåndsvisning.");
  if (state.mode === "inspire")
    return t(
      "Forslag laves, når du trykker. Vælg derefter en ret for at få hele opskriften.",
    );
  return t(
    "AI-genereret på bestilling. Ekstra ingredienser bliver vist tydeligt.",
  );
}
function coolingDown() {
  return Date.now() < state.retryAt;
}
function startCooldown(error) {
  state.retryAt = Math.max(state.retryAt, Date.now() + error.retryAfter);
  state.retryMessage = errorText(error.message);
  state.retryLanguage = getLanguage();
  clearTimeout(retryTimer);
  function resume() {
    if (coolingDown())
      retryTimer = setTimeout(
        resume,
        Math.min(state.retryAt - Date.now(), 2147483647),
      );
    else renderRecipes();
  }
  resume();
}
function connectionStatusText() {
  if (state.configurationFailed) return t("Ikke tilsluttet");
  if (!state.ready) return t("Indlæser");
  if (state.demo) return t("Demo · eksempeldata");
  return t("Salling · tilsluttet");
}
function renderRecipes() {
  const inspire = state.mode === "inspire";
  const offers = selectedOffers();
  const conflict =
    !inspire && state.vegetarian && offers.some(vegetarianConflict);
  const candidates = inspire
    ? ideaCandidates(state.store?.offers || [], state.variant, state.vegetarian)
    : null;
  $("#offers").hidden = inspire;
  $("#recipes").classList.toggle("inspiration-mode", inspire);
  $("#recipes-title").textContent = inspire
    ? t("Lad os finde på noget godt.")
    : t("3. Lav en opskrift");
  $(".generation-intro").textContent = inspire
    ? t(
        "AI vælger råvarerne og foreslår op til tre retter. Du vælger det, du har lyst til.",
      )
    : t("En ny opskrift lavet med netop de varer, du vælger.");
  $("#selected-products").innerHTML = inspire
    ? `<div class="inspiration-source"><span class="selection-caption">${state.store ? escapeHtml(state.store.name) : t("FIND EN BUTIK FØRST")}</span><p>${!state.store ? t("Vælg en butik for at få forslag fra dens datovarer.") : candidates.offers.length ? `${t("Forslagene tager udgangspunkt i")} ${candidates.offers.length}${candidates.total > candidates.offers.length ? ` ${t("af")} ${candidates.total}` : ""} ${t("forskellige datovarer.")} ${candidates.total > candidates.offers.length ? t("Nye forslag tager et andet udvalg med.") : t("Du behøver ikke vælge ingredienser først.")}` : t(emptyIdeasMessage(state.vegetarian))}</p></div>`
    : offers.length
      ? `<span class="selection-caption">${t("OPSKRIFTEN SKAL BRUGE")}</span><div class="product-chips">${offers.map((o) => `<span>${escapeHtml(o.name)}</span>`).join("")}</div>`
      : `<p class="muted">${t("Vælg varer ovenfor. Der laves først en opskrift, når du trykker på knappen.")}</p>`;
  $("#generate").disabled =
    !(inspire ? candidates.offers.length : offers.length) ||
    conflict ||
    state.generating ||
    coolingDown() ||
    !state.config?.recipeEndpoint ||
    (inspire && state.variant >= 20);
  const buttonLabel = generationButtonLabel();
  $("#generate").innerHTML = state.generating
    ? `${spinner}<span>${buttonLabel}</span>`
    : `${buttonLabel} ${icon("arrow")}`;
  $("#generate").setAttribute("aria-busy", String(state.generating));
  $("#cancel-generation").hidden = !state.generating;
  $("#generation-status").classList.toggle("is-loading", state.generating);
  $("#generation-status").textContent = conflict
    ? t(VEGETARIAN_CONFLICT)
    : generationStatusText();
  renderIdeas();
  const recipe = state.generatedRecipe;
  if (!recipe) {
    $("#recipe-list").innerHTML = "";
    return;
  }
  if (recipe.status === "cannot_create") {
    $("#recipe-list").innerHTML =
      `<div class="empty"><h3>${t("Prøv et andet udvalg")}</h3><p>${escapeHtml(recipe.reason)}</p></div>`;
    return;
  }
  const extras = recipe.ingredients.filter(
    (i) => i.productId === null && i.pantryItem === null,
  );
  $("#recipe-list").innerHTML =
    `<article class="recipe-card generated-card"><div class="recipe-card-top"><span class="match-badge">${t("Ny AI-opskrift")} · ${recipe.servings} ${recipe.servings === 1 ? t("person") : t("personer")}</span><span class="recipe-time">${icon("clock")}${recipe.minutes} min.</span></div><h3>${escapeHtml(recipe.title)}</h3><p>${escapeHtml(recipe.description)}</p>${costSummary(recipeCost(recipe, state.recipeContext))}<div class="recipe-provenance"><strong>${inspire ? t("Bruger disse datovarer") : t("Bruger dine valgte varer")}</strong><p>${state.recipeContext.products.map((p) => escapeHtml(p.name)).join(" · ")}</p></div><div class="recipe-extras"><strong>${extras.length ? t("Køb også") : t("Ingen ekstra indkøb")}</strong><p>${extras.length ? extras.map((i) => escapeHtml(i.name)).join(", ") : t("Resten er på din liste over basisvarer.")}</p></div><div class="recipe-card-bottom"><button data-recipe="generated" class="recipe-link">${t("Se opskrift og indkøbsliste")} ${icon("arrow")}</button>${!inspire ? `<button id="another-recipe" class="text-button" ${conflict || state.variant >= 20 || state.generating || coolingDown() || !offers.length ? "disabled" : ""}>${t("Lav en anden idé")}</button>` : ""}</div></article>`;
}
function renderIdeas() {
  const result = state.ideas;
  $("#ideas-list").hidden = state.mode !== "inspire";
  if (!result) {
    $("#ideas-list").innerHTML = "";
    return;
  }
  if (result.status === "cannot_create") {
    $("#ideas-list").innerHTML =
      `<div class="empty"><h3>${t("Prøv en anden butik eller andre madvalg")}</h3><p>${escapeHtml(result.reason)}</p></div>`;
    return;
  }
  const byProduct = new Map(
    state.ideasContext.input.products.map((p, index) => [
      p.id,
      state.ideasContext.offers[index],
    ]),
  );
  $("#ideas-list").innerHTML =
    result.ideas
      .map((idea, i) => {
        const available = idea.productIds.every(
          (id) => !byProduct.get(id).unavailable,
        );
        return `<article class="idea-card"><div class="idea-top"><span class="idea-number">${t("IDÉ")} 0${i + 1}</span><span class="recipe-time">${icon("clock")}${t("ca.")} ${idea.minutes} min.</span></div><h3>${escapeHtml(idea.title)}</h3><p class="idea-description">${escapeHtml(idea.description)}</p>${ideaCostSummary(idea, state.ideasContext, available)}<div class="idea-products"><strong>${t("Fra butikkens datovarer")}</strong><ul>${idea.productIds.map((id) => `<li>${escapeHtml(byProduct.get(id).name)}</li>`).join("")}</ul></div><p class="idea-extras"><strong>${idea.extraIngredients.length ? t("Køb også") : t("Resten fra dit køkken")}</strong><br>${idea.extraIngredients.length ? idea.extraIngredients.map(escapeHtml).join(", ") : t("Bruger dine angivne basisvarer.")}</p><button class="secondary-button" data-idea="${i}" aria-busy="${state.generating && state.generationKind === "recipe" && state.activeIdea === i}" ${state.generating || coolingDown() || !available ? "disabled" : ""}>${state.generating && state.generationKind === "recipe" && state.activeIdea === i ? `${spinner}<span>${t("Skriver opskrift …")}</span>` : `${t("Lav denne opskrift")} ${icon("arrow")}`}</button></article>`;
      })
      .join("") +
    `<p class="ideas-note">${t("Forslagene er AI-genererede. Mængder og den endelige indkøbsliste kommer med den fulde opskrift.")}</p>`;
}
async function runGeneration({ kind, input, onResult }) {
  const requestId = ++state.generationId;
  generationController = new AbortController();
  state.generating = true;
  state.generationKind = kind;
  state.generationMessage = "";
  renderRecipes();
  try {
    const data = await requestRecipe(
      kind === "ideas"
        ? ideasEndpoint(state.config.recipeEndpoint)
        : state.config.recipeEndpoint,
      input,
      AbortSignal.any([
        generationController.signal,
        AbortSignal.timeout(60000),
      ]),
    );
    if (requestId !== state.generationId) return;
    removeExpiredOffers();
    if (requestId !== state.generationId) return;
    onResult(data);
  } catch (error) {
    if (error.status === 429 && error.retryAfter > 0) {
      startCooldown(error);
      if (requestId !== state.generationId) renderRecipes();
    } else if (requestId === state.generationId)
      state.generationMessage =
        error.name === "AbortError"
          ? t("Genereringen er annulleret.")
          : error.message;
  } finally {
    if (requestId === state.generationId) {
      state.generating = false;
      renderRecipes();
    }
  }
}
async function generateSuggestions() {
  if (state.generating || coolingDown()) return;
  state.extraPantry = $("#extra-pantry").value;
  const variant = state.ideasContext ? state.ideasContext.input.variant + 1 : 0;
  let context;
  try {
    context = ideasInput(state.store?.offers || [], { ...state, variant });
  } catch (error) {
    state.generationMessage = error.message;
    renderRecipes();
    return;
  }
  state.activeIdea = null;
  return runGeneration({
    kind: "ideas",
    input: context.input,
    onResult(data) {
      const result = validateIdeas(data, context.input);
      if (result.status === "cannot_create" && state.ideas?.status === "ok") {
        state.generationMessage = result.reason;
        return;
      }
      reconcileOffers(context, currentOffersById());
      state.ideas = result;
      state.ideasContext = context;
      state.variant = variant;
    },
  });
}
async function generate(ideaIndex, variant = state.variant) {
  if (state.generating || coolingDown()) return;
  const selectedCount = state.selected.size;
  removeExpiredOffers();
  if (state.mode === "manual" && selectedCount !== state.selected.size) return;
  if (state.mode === "inspire" && ideaIndex === undefined)
    return generateSuggestions();
  state.extraPantry = $("#extra-pantry").value;
  let input, snapshot;
  const fromIdea = state.mode === "inspire";
  try {
    if (fromIdea) {
      const idea = state.ideas?.ideas[ideaIndex];
      if (!idea || !state.ideasContext) return;
      const prepared = recipeFromIdea(
        idea,
        state.ideasContext,
        state.store?.offers || [],
        state,
      );
      input = prepared.input;
      snapshot = prepared.offers.map((o) => ({ ...o }));
      state.activeIdea = ideaIndex;
    } else {
      input = generationInput(state.store?.offers || [], state.selected, {
        ...state,
        variant,
      });
      snapshot = selectedOffers().map((o) => ({ ...o }));
    }
  } catch (error) {
    state.generationMessage = error.message;
    renderRecipes();
    return;
  }
  return runGeneration({
    kind: "recipe",
    input,
    onResult(data) {
      const recipe = validateRecipe(data, input);
      const context = {
        ...input,
        offers: snapshot,
        storeName: state.store.name,
        model: data.model || t("Sprogmodel"),
        provider: data.provider || "",
        generatedAt: data.generatedAt || new Date().toISOString(),
      };
      reconcileOffers(context, currentOffersById());
      if (context.offers.some((offer) => offer.unavailable))
        throw new Error(
          "En vare i forslaget er udløbet eller ændret. Hent nye forslag.",
        );
      if (
        recipe.status === "cannot_create" &&
        state.generatedRecipe?.status === "ok"
      ) {
        state.generationMessage = recipe.reason;
        return;
      }
      state.generatedRecipe = recipe;
      state.recipeContext = context;
      if (!fromIdea) state.variant = variant;
      if (recipe.status === "ok" && (fromIdea || $("#recipe-dialog").open))
        showRecipe(ideaIndex);
    },
  });
}
function shoppingText(recipe) {
  const context = state.recipeContext;
  return `${recipe.title} — ${recipe.servings} ${recipe.servings === 1 ? t("person") : t("personer")}\n${t("AI-genereret opskrift")}\n${t("Butik:")} ${context.storeName}\n\n${recipe.ingredients.map((i) => `${i.quantity} ${i.name} [${i.productId ? t("valgt datovare") : i.pantryItem ? t("har hjemme") : t("køb også")}]`).join("\n")}\n\n${costText(recipeCost(recipe, context))}\n\n${recipe.steps.map((s, i) => `${i + 1}. ${s}`).join("\n\n")}\n\n${t("AI-opskriften er ikke køkkentestet. Tjek mængder, tilberedning, allergener og holdbarhed.")}\nNærmad · https://huayuansong.github.io/naermad/`;
}
function showRecipe(ideaIndex) {
  removeExpiredOffers();
  const recipe = state.generatedRecipe,
    context = state.recipeContext;
  if (!recipe || recipe.status !== "ok" || !context) return;
  recipeOpener =
    ideaIndex === undefined
      ? "[data-recipe]"
      : '[data-idea="' + ideaIndex + '"]';
  const checked =
    dialogRecipe === recipe
      ? [...document.querySelectorAll(".shopping-list input")].map(
          (item) => item.checked,
        )
      : [];
  dialogRecipe = recipe;
  const cost = recipeCost(recipe, context);
  const offerById = new Map(
    context.products.map((p, i) => [p.id, context.offers[i]]),
  );
  const group = (title, items) =>
    items.length
      ? `<h4>${title}</h4><ul>${items.map((i) => `<li><label><input type="checkbox"><span><strong>${escapeHtml(i.quantity)}</strong> ${escapeHtml(i.name)}</span></label>${i.productId ? `<small class="detail-product">${escapeHtml(offerById.get(i.productId).name)} · <span data-offer-price="${i.productId}">${offerPrice(offerById.get(i.productId))}</span></small>` : ""}</li>`).join("")}</ul>`
      : "";
  $("#recipe-detail").innerHTML =
    `<div class="eyebrow">${t("AI-GENERERET")} · ${recipe.minutes} ${t("MINUTTER")} · ${recipe.servings} ${recipe.servings === 1 ? t("PERSON") : t("PERSONER")}</div><h2 id="recipe-dialog-title">${escapeHtml(recipe.title)}</h2><p class="recipe-intro">${escapeHtml(recipe.description)}</p><section class="recipe-costs" aria-label="${t("Pris på nedsatte varer")}"><div id="recipe-cost-summary" role="status" aria-live="polite">${costSummary(cost)}</div>${costBreakdown(cost)}</section><div class="recipe-detail-layout"><div class="shopping-list"><h3>${t("Din indkøbsliste")}</h3>${group(
      t("Valgte datovarer"),
      recipe.ingredients.filter((i) => i.productId !== null),
    )}${group(
      t("Køb også"),
      recipe.ingredients.filter(
        (i) => i.productId === null && i.pantryItem === null,
      ),
    )}${group(
      t("Fra dit køkken"),
      recipe.ingredients.filter((i) => i.pantryItem !== null),
    )}<p class="list-note">${t("Tjek pakkestørrelser. Mængderne er til {count} personer; én nedsat pakke dækker ikke nødvendigvis behovet.", { count: recipe.servings })}</p></div><div class="method"><h3>${t("Sådan gør du")}</h3><ol>${recipe.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol><p class="recipe-caution">${t("AI-opskriften er ikke køkkentestet. Tjek tilberedning, allergener og varernes holdbarhed.")}</p></div></div><div class="dialog-actions"><button id="copy-list" class="primary-button">${t("Kopiér indkøbsliste")}</button><button id="download-list" class="secondary-button">${t("Gem som tekst")}</button><button id="print-recipe" class="text-button">${t("Udskriv")}</button><span id="copy-status" role="status"></span></div><p class="generation-credit">${t("Lavet")} ${formatTime(context.generatedAt)} · ${escapeHtml(context.model)}</p>`;
  document.querySelectorAll(".shopping-list input").forEach((item, index) => {
    item.checked = checked[index] ?? false;
  });
  if (!$("#recipe-dialog").open) $("#recipe-dialog").showModal();
}

$("#recipe-dialog").addEventListener("close", () => {
  // Rendering prices or a new result replaces the original button.
  if (!recipeOpener || $("#recipe-dialog").open) return;
  const button = $(recipeOpener);
  (button && !button.disabled ? button : $("[data-recipe]"))?.focus();
});

function currentOffersById() {
  const now = Date.now();
  return new Map(
    (state.store?.offers || [])
      .filter((o) => Date.parse(o.endsAt) > now)
      .map((o) => [o.id, o]),
  );
}
function reconcileOffers(context, active) {
  if (!context) return false;
  let changed = false;
  context.offers = context.offers.map((previous) => {
    const offer = active.get(previous.id);
    if (!offer && previous.unavailable) return previous;
    if (!offer) {
      changed = true;
      return { ...previous, unavailable: true, price: null, stock: null };
    }
    if (
      previous.unavailable ||
      offer.price !== previous.price ||
      offer.stock !== previous.stock
    )
      changed = true;
    return offer;
  });
  return changed;
}
function reconcileStore() {
  const active = currentOffersById();
  state.selected = new Set([...state.selected].filter((id) => active.has(id)));
  reconcileOffers(state.ideasContext, active);
  const changed = reconcileOffers(state.recipeContext, active);
  if (changed && $("#recipe-dialog").open) {
    // Replace just the price breakdown. Keep the checklist, scroll and open dialog.
    const cost = recipeCost(state.generatedRecipe, state.recipeContext);
    const details = $("#recipe-dialog .cost-breakdown");
    const wasOpen = details.open;
    const focusId = details.contains(document.activeElement)
      ? document.activeElement.id
      : "";
    details.outerHTML = costBreakdown(cost);
    $("#recipe-dialog .cost-breakdown").open = wasOpen;
    if (focusId)
      document.getElementById(focusId)?.focus({ preventScroll: true });
    $("#recipe-cost-summary").innerHTML = costSummary(cost);
    for (const line of cost.lines) {
      for (const price of document.querySelectorAll(
        `[data-offer-price="${line.id}"]`,
      ))
        price.textContent = offerPrice(line.offer);
    }
  }
  renderOffers();
  renderRecipes();
}
async function loadStores(origin, { reset = false } = {}) {
  if (!state.ready) return;
  const request = ++state.fetchId;
  const radius = Number($("#radius").value);
  const samePlace =
    !reset &&
    state.origin?.lat === origin.lat &&
    state.origin?.lon === origin.lon;
  busy(true);
  message(t("Finder butikker …"));
  try {
    // Commit the location, radius and stock together, only after a successful lookup.
    const result = state.demo
      ? {
          stores: normalizeStores(state.demoInventory, origin, radius),
          fetchedAt: Date.now(),
          capped: false,
        }
      : await state.api.nearby(origin, radius);
    if (request !== state.fetchId) return;
    state.origin = origin;
    state.radius = radius;
    state.stores = result.stores;
    state.fetchedAt = result.fetchedAt;
    state.capped = result.capped;
    state.stockRefreshFailed = false;
    const retained =
      samePlace && state.stores.find((store) => store.id === state.store?.id);
    const missingStore =
      samePlace && !retained && state.generatedRecipe?.status === "ok";
    if (retained || missingStore) {
      state.store = retained || { ...state.store, offers: [] };
      reconcileStore();
      renderStores();
    } else {
      state.store = null;
      selectStore(state.stores[0]?.id);
    }
    scheduleExpiry();
    updateMap(true);
    message(
      missingStore
        ? t(
            "Den valgte butik er ikke med i det seneste svar. Din opskrift er stadig tilgængelig.",
          )
        : state.stores.length
          ? ""
          : state.demo
            ? t(
                "Der er ingen demobutikker tæt på dette sted. Prøv Aarhus-demoen. Live butikker kræver en Salling-tilslutning.",
              )
            : t(
                "Salling returnerede ingen deltagende butikker i området. Prøv en større radius eller et andet sted.",
              ),
    );
  } catch (e) {
    if (request !== state.fetchId) return;
    if (state.fetchedAt !== null) {
      state.stockRefreshFailed = true;
      $("#radius").value = String(state.radius);
      removeExpiredOffers();
    } else {
      // Keep the failed location available to retry without geocoding it again.
      state.origin = origin;
      state.radius = radius;
      updateMap(true);
    }
    renderStores();
    message(e.message, true);
  } finally {
    if (request === state.fetchId) busy(false);
  }
}
function resetDemo() {
  if (!state.ready) return;
  ++state.searchId;
  state.demo = true;
  state.demoInventory = demoData();
  state.radius = 3;
  $("#radius").value = "3";
  $("#address").value = "";
  $("#addresses").hidden = true;
  $("#mode-badge").textContent = t("Demo · eksempeldata");
  $("#mode-badge").classList.remove("live");
  $("#demo-notice").hidden = false;
  loadStores({ ...DEMO_ORIGIN }, { reset: true });
}
$("#language").addEventListener("change", (event) => {
  const hadResult = state.generating || state.generatedRecipe || state.ideas;
  state.extraPantry = $("#extra-pantry").value;
  setLanguage(event.target.value);
  state.language = getLanguage();
  invalidateGeneration();
  localizeStatic();
  $("#mode-badge").textContent = connectionStatusText();
  if (hadResult)
    state.generationMessage = t(
      "Sproget er ændret. Lav nye forslag eller en opskrift på det valgte sprog.",
    );
  message(
    state.configurationFailed ? configurationError : "",
    state.configurationFailed,
  );
  busy(state.busy, state.findingPlace);
  renderStores();
  renderOffers();
  renderRecipes();
  const heading = $("#addresses > p");
  if (heading) heading.textContent = t("Vælg det rigtige sted");
  if (map) {
    const zoomIn = document.querySelector(".leaflet-control-zoom-in"),
      zoomOut = document.querySelector(".leaflet-control-zoom-out");
    if (zoomIn) {
      zoomIn.title = getLanguage() === "en" ? "Zoom in" : "Zoom ind";
      zoomIn.setAttribute("aria-label", zoomIn.title);
    }
    if (zoomOut) {
      zoomOut.title = getLanguage() === "en" ? "Zoom out" : "Zoom ud";
      zoomOut.setAttribute("aria-label", zoomOut.title);
    }
    updateMap();
  }
});
function dismissAddresses() {
  if ($("#addresses").hidden) return;
  $("#addresses").hidden = true;
  message();
}
$(".search-section").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#addresses").hidden) {
    event.preventDefault();
    dismissAddresses();
    $("#address").focus();
  }
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".search-section")) dismissAddresses();
});
$("#address").addEventListener("input", () => {
  // A result for the old text must never select a location for the new query.
  if (state.findingPlace) {
    ++state.searchId;
    busy(false);
    message();
  }
  dismissAddresses();
});
$("#search-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.ready || state.busy) return;
  const id = ++state.searchId;
  $("#addresses").hidden = true;
  busy(true, true);
  message(t("Søger efter adressen …"));
  try {
    const addresses = await state.api.search($("#address").value);
    if (id !== state.searchId) return;
    if (!addresses.length) {
      message(
        t("Ingen adresser fundet. Prøv gadenavn og by, eller et kendt sted."),
      );
      return;
    }
    $("#addresses").innerHTML =
      `<p>${t("Vælg det rigtige sted")}</p>${addresses.map((p, i) => `<button type="button" data-address="${i}">${icon("pin")}<span>${escapeHtml(p.label)}</span>${icon("arrow")}</button>`).join("")}`;
    $("#addresses").hidden = false;
    $("#addresses")._places = addresses;
    message(t("Vælg en adresse nedenfor."));
  } catch (e) {
    if (id === state.searchId) message(e.message, true);
  } finally {
    if (id === state.searchId) busy(false);
  }
});
$("#addresses").addEventListener("click", (e) => {
  const button = e.target.closest("[data-address]");
  if (!button) return;
  const place = $("#addresses")._places[Number(button.dataset.address)];
  ++state.searchId;
  $("#address").value = place.label;
  $("#addresses").hidden = true;
  loadStores(place);
});
$("#radius").addEventListener("change", () => {
  if (state.origin && $("#addresses").hidden) loadStores(state.origin);
});
$("#locate").addEventListener("click", () => {
  if (!state.ready) return;
  if (!navigator.geolocation) {
    message(
      t(
        "Denne browser understøtter ikke positionsdeling. Skriv en adresse i stedet.",
      ),
      true,
    );
    return;
  }
  const id = ++state.searchId;
  $("#addresses").hidden = true;
  busy(true, true);
  message(t("Venter på din position …"));
  navigator.geolocation.getCurrentPosition(
    (p) => {
      if (id !== state.searchId) return;
      loadStores({
        lat: p.coords.latitude,
        lon: p.coords.longitude,
        label: "Din position",
      });
    },
    () => {
      if (id !== state.searchId) return;
      busy(false);
      message(
        t("Positionen kunne ikke hentes. Du kan skrive din adresse i stedet."),
        true,
      );
    },
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
  );
});
$("#refresh").addEventListener("click", () => loadStores(state.origin));
$("#stores").addEventListener("click", (e) => {
  const button = e.target.closest("[data-store]");
  if (button) selectStore(button.dataset.store);
});
$("#offers").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-reset")) return resetDemo();

  if (b.dataset.offer) {
    const id = b.dataset.offer;
    if (state.selected.has(id)) state.selected.delete(id);
    else if (state.selected.size < MAX_PRODUCTS) state.selected.add(id);
    else {
      message(
        t("Vælg højst {count} varer til én opskrift.", { count: MAX_PRODUCTS }),
      );
      return;
    }
    invalidateGeneration();
    renderOffers();
    renderRecipes();
    document
      .querySelector(`[data-offer="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
  }
  if (b.id === "clear-selection") {
    state.selected.clear();
    invalidateGeneration();
    renderOffers();
    renderRecipes();
  }
  if (b.id === "show-more") {
    state.expanded = !state.expanded;
    renderOffers();
    $("#show-more")?.focus({ preventScroll: true });
  }
});
for (const [selector, key, convert] of [
  ["#vegetarian", "vegetarian", (el) => el.checked],
  ["#max-minutes", "maxMinutes", (el) => Number(el.value)],
  ["#servings", "servings", (el) => Number(el.value)],
  ["#pantry", "pantry", (el) => el.checked],
  ["#extra-pantry", "extraPantry", (el) => el.value],
])
  $(selector).addEventListener(
    key === "extraPantry" ? "input" : "change",
    (e) => {
      state[key] = convert(e.target);
      invalidateGeneration();
      renderRecipes();
    },
  );
document.querySelectorAll('[name="recipe-mode"]').forEach((radio) =>
  radio.addEventListener("change", (e) => {
    state.mode = e.target.value;
    invalidateGeneration();
    renderRecipes();
  }),
);
$("#ideas-list").addEventListener("click", (e) => {
  const button = e.target.closest("[data-idea]");
  if (button) generate(Number(button.dataset.idea));
});
$("#generate").addEventListener("click", () => generate());
$("#cancel-generation").addEventListener("click", () => {
  cancelPendingGeneration();
  state.generationMessage = t("Genereringen er annulleret.");
  renderRecipes();
});
$("#recipe-list").addEventListener("click", (e) => {
  if (e.target.closest("[data-recipe]")) showRecipe();
  if (e.target.closest("#another-recipe")) {
    generate(undefined, state.variant + 1);
  }
});
$("#map-disclosure").addEventListener("toggle", openMap);
$("#demo-reset").addEventListener("click", resetDemo);
$("#about-button").addEventListener("click", () =>
  $("#about-dialog").showModal(),
);
document.querySelectorAll("dialog").forEach((dialog) => {
  dialog
    .querySelector(".dialog-close")
    .addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      )
        dialog.close();
    }
  });
});
$("#recipe-detail").addEventListener("input", (e) => {
  const input = e.target.closest("[data-cost-quantity]");
  if (!input || !state.recipeContext || state.generatedRecipe?.status !== "ok")
    return;
  const context = state.recipeContext;
  context.costQuantities ||= {};
  context.costQuantities[input.dataset.costQuantity] =
    input.value === "" ? null : input.valueAsNumber;
  input.setAttribute(
    "aria-invalid",
    String(!input.value || !input.validity.valid),
  );
  const cost = recipeCost(state.generatedRecipe, context);
  const summary = costSummary(cost);
  $("#recipe-cost-summary").innerHTML = summary;
  $("#recipe-list .cost-summary").outerHTML = summary;
  const line = cost.lines.find(
    (item) => item.id === input.dataset.costQuantity,
  );
  const row = input.closest("[data-cost-row]");
  row.querySelector(".cost-line-total").textContent = costLineTotal(line);
  row.querySelector(".cost-line-note").textContent = costLineNote(line);
  row.querySelector(".cost-equation").textContent = costLineEquation(line);
  row.querySelector(".cost-stock-warning").hidden = !line.shortStock;
});
$("#recipe-detail").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b || !dialogRecipe) return;
  removeExpiredOffers();
  if (b.id === "copy-list") {
    try {
      await navigator.clipboard.writeText(shoppingText(dialogRecipe));
      $("#copy-status").textContent = t("Kopieret!");
    } catch {
      $("#copy-status").textContent = t(
        "Kopiering blev blokeret. Brug “Gem som tekst”.",
      );
    }
  }
  if (b.id === "download-list") {
    const url = URL.createObjectURL(
      new Blob([shoppingText(dialogRecipe)], {
        type: "text/plain;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      getLanguage() === "en" ? "naermad-recipe.txt" : "naermad-opskrift.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (b.id === "print-recipe") window.print();
});

async function boot() {
  try {
    // Runtime connection settings can change independently of the bundled app.
    const response = await fetch("./config.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const config = response.ok && (await response.json());
    if (
      !config ||
      typeof config.sallingFrontendKey !== "string" ||
      typeof config.geocoderUrl !== "string" ||
      typeof config.tileUrl !== "string"
    )
      throw new Error("Missing runtime configuration");
    state.config = config;
    state.api = createApi(state.config);
    state.demo = !state.config.sallingFrontendKey;
    state.ready = true;
    busy(false);
    if (state.demo) resetDemo();
    else {
      $("#mode-badge").textContent = t("Salling · tilsluttet");
      $("#mode-badge").classList.add("live");
      renderStores();
      renderOffers();
      renderRecipes();
    }
    openMap();
  } catch {
    state.ready = false;
    state.configurationFailed = true;
    busy(false);
    message(configurationError, true);
    $("#mode-badge").textContent = t("Ikke tilsluttet");
  }
}
function removeExpiredOffers() {
  const now = Date.now();
  let changed = false;
  let currentStoreChanged = false;
  for (const store of state.stores) {
    const previousCount = store.offers.length;
    store.offers = store.offers.filter(
      (offer) => Date.parse(offer.endsAt) > now,
    );
    if (store.offers.length !== previousCount) {
      changed = true;
      currentStoreChanged ||= store.id === state.store?.id;
    }
  }
  if (!changed) return;
  if (currentStoreChanged) {
    reconcileStore();
    message(t("Udløbne tilbud er fjernet. Vælg eventuelt en anden vare."));
  }
  renderStores();
}
// Timers can be suspended in a background tab. Always recheck on return.
function scheduleExpiry() {
  clearTimeout(expiryTimer);
  let next = Infinity;
  for (const store of state.stores)
    for (const offer of store.offers)
      next = Math.min(next, Date.parse(offer.endsAt));
  if (Number.isFinite(next))
    expiryTimer = setTimeout(
      () => {
        removeExpiredOffers();
        scheduleExpiry();
      },
      Math.min(Math.max(0, next - Date.now()), 2147483647),
    );
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    removeExpiredOffers();
    scheduleExpiry();
  }
});
boot();
