"use client";
/* Browser URL/storage hydration and query resets intentionally synchronize external state. */
/* eslint-disable react-hooks/set-state-in-effect */
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CourtSlot, Venue, VenueResult } from "@/lib/domain";
import { venues } from "@/lib/venues";
import { venueCalendarUrl } from "@/lib/booking";
import {
  addDays,
  defaultSearch,
  helsinkiDate,
  helsinkiTime,
  minutes,
  isDate,
  SEARCH_DAYS,
} from "@/lib/time";
type Search = { date: string; startTime: string; endTime: string };
type Result = { slots: CourtSlot[]; status: Omit<VenueResult, "slots">; refresh: number };
const venueIds = venues.map((venue) => venue.id);
const previousVenueIds = [
  "tennispuisto",
  "rosegarden",
  "martinmaki",
  "cherry",
  "smash",
  "olari",
  "esport",
];
const selectionKey = "kentälle:venue-selection";
function initialSelection(params: URLSearchParams) {
  if (params.has("venueIds")) {
    const requested = params.get("venueIds")!.split(",");
    return venueIds.filter((id) => requested.includes(id));
  }
  try {
    const selection = JSON.parse(localStorage.getItem(selectionKey) || "null");
    if (selection === "all") return venueIds;
    if (Array.isArray(selection)) return venueIds.filter((id) => selection.includes(id));
    const legacy = JSON.parse(localStorage.getItem("kentälle:venues") || "null");
    if (Array.isArray(legacy)) {
      // Earlier versions persisted their complete seven-club default on every visit.
      const wasDefault =
        legacy.length === previousVenueIds.length &&
        previousVenueIds.every((id) => legacy.includes(id));
      return wasDefault ? venueIds : venueIds.filter((id) => legacy.includes(id));
    }
  } catch {}
  return venueIds;
}

async function loadVenue(
  venue: Venue,
  date: string,
  refresh: number,
  signal: AbortSignal,
): Promise<Result> {
  let code: "rate_limited" | "network_error" = "network_error";
  try {
    const params = new URLSearchParams({ date, venueIds: venue.id });
    const response = await fetch(`/api/availability?${params}`, { signal });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data.slots) && data.providers?.[0]?.venueId === venue.id) {
        return { slots: data.slots, status: data.providers[0], refresh };
      }
    }
    if (response.status === 429) code = "rate_limited";
  } catch {}
  return {
    slots: [],
    refresh,
    status: {
      venueId: venue.id,
      provider: venue.provider,
      status: "error",
      fetchedAt: null,
      error: { code, message: "" },
    },
  };
}
const emptyResults: Record<string, Result> = {};
const money = new Intl.NumberFormat("fi-FI", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});
const errors: Record<string, string> = {
  unsupported_range: "Päivä ei ole vielä varattavissa verkossa.",
  rate_limited: "Varauspalvelu on ruuhkautunut. Kokeile hetken kuluttua.",
  configuration_error: "Saatavuushaku ei ole vielä käytössä.",
};
function Arrow() {
  return <span aria-hidden="true">↗</span>;
}
function Duration({ value }: { value: number }) {
  return (
    <>
      {value % 60
        ? `${Math.floor(value / 60) ? Math.floor(value / 60) + " h " : ""}${value % 60} min`
        : `${value / 60} h`}
    </>
  );
}
function shortDate(date: string) {
  return `${Number(date.slice(8))}.${Number(date.slice(5, 7))}.`;
}
const times = Array.from(
  { length: 49 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);

export default function CourtFinder() {
  const [search, setSearch] = useState<Search | null>(null);
  const [selected, setSelected] = useState<string[]>(venueIds);
  const [duration, setDuration] = useState(60);
  const [sort, setSort] = useState("earliest");
  const [storedResults, setResults] = useState<Record<string, Result>>({});
  const [resultDate, setResultDate] = useState<string>();
  const requests = useRef(new Map<string, AbortController>());
  const [refresh, setRefresh] = useState(0);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [shareMessage, setShareMessage] = useState("");
  const [now, setNow] = useState(0);
  const today = now ? helsinkiDate(new Date(now)) : "";
  useEffect(() => {
    const defaults = defaultSearch();
    const params = new URLSearchParams(window.location.search);
    setSelected(initialSelection(params));
    const date = params.get("date");
    const startTime = params.get("startTime"),
      endTime = params.get("endTime");
    let range = { startTime: defaults.startTime, endTime: defaults.endTime };
    try {
      if (
        startTime &&
        endTime &&
        minutes(startTime) < minutes(endTime) &&
        times.includes(startTime) &&
        times.includes(endTime)
      )
        range = { startTime, endTime };
    } catch {}
    setSearch({
      date:
        date &&
        isDate(date) &&
        date >= helsinkiDate() &&
        date <= addDays(helsinkiDate(), SEARCH_DAYS)
          ? date
          : defaults.date,
      ...range,
    });
    if ([60, 90, 120, 0].includes(Number(params.get("duration"))) && params.has("duration"))
      setDuration(Number(params.get("duration")));
    if (params.get("sort") === "price") setSort("price");
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);
  const date = search?.date;
  useEffect(() => {
    if (today)
      setSearch((current) =>
        current && current.date < today ? defaultSearch(new Date(now)) : current,
      );
  }, [today, now]);
  const results = resultDate === date ? storedResults : emptyResults;
  useEffect(() => {
    let lastRefresh = Date.now();
    const update = () => {
      if (document.visibilityState === "visible" && Date.now() - lastRefresh >= 30000) {
        lastRefresh = Date.now();
        setRefresh((n) => n + 1);
      }
    };
    const timer = setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    setResults({});
    setExpanded([]);
    setResultDate(date);
  }, [date]);
  useEffect(() => {
    const current = requests.current;
    return () => {
      for (const controller of current.values()) controller.abort();
      current.clear();
    };
  }, [date, refresh]);
  useEffect(() => {
    if (!date) return;
    const current = requests.current;
    for (const venue of venues) {
      if (!selected.includes(venue.id) || current.has(venue.id)) continue;
      const controller = new AbortController();
      current.set(venue.id, controller);
      const timer = setTimeout(() => controller.abort(), 60000);
      void loadVenue(venue, date, refresh, controller.signal)
        .then((result) => {
          if (current.get(venue.id) === controller)
            setResults((previous) => ({ ...previous, [venue.id]: result }));
        })
        .finally(() => clearTimeout(timer));
    }
  }, [date, refresh, selected]);
  useEffect(() => {
    if (!search) return;
    const params = new URLSearchParams({
      ...search,
      venueIds: selected.join(","),
      duration: String(duration),
    });
    if (sort === "price") params.set("sort", sort);
    window.history.replaceState(null, "", `?${params}`);
    try {
      localStorage.setItem(
        selectionKey,
        JSON.stringify(selected.length === venueIds.length ? "all" : selected),
      );
    } catch {}
  }, [search, selected, duration, sort]);
  const filtered = useMemo(() => {
    const map: Record<string, CourtSlot[]> = {};
    if (!search) return map;
    for (const venue of venues) {
      map[venue.id] = (results[venue.id]?.slots || [])
        .filter(
          (s) =>
            Date.parse(s.start) > now &&
            (!duration || s.durationMinutes === duration) &&
            minutes(helsinkiTime(s.start)) >= minutes(search.startTime) &&
            (helsinkiDate(new Date(s.end)) > search.date ? 1440 : minutes(helsinkiTime(s.end))) <=
              minutes(search.endTime),
        )
        .sort(
          (a, b) =>
            (sort === "price" ? (a.price ?? Infinity) - (b.price ?? Infinity) : 0) ||
            a.start.localeCompare(b.start) ||
            a.courtName.localeCompare(b.courtName, "fi", { numeric: true }) ||
            a.durationMinutes - b.durationMinutes,
        );
    }
    return map;
  }, [results, search, duration, sort, now]);
  const shownVenues = venues
    .filter((v) => selected.includes(v.id))
    .sort((a, b) => {
      const aSlot = filtered[a.id]?.[0],
        bSlot = filtered[b.id]?.[0];
      if (!aSlot || !bSlot) return Number(!aSlot) - Number(!bSlot);
      return sort === "price"
        ? (aSlot.price ?? Infinity) - (bSlot.price ?? Infinity)
        : aSlot.start.localeCompare(bSlot.start);
    });
  const count = shownVenues.reduce((sum, v) => sum + (filtered[v.id]?.length || 0), 0);
  const loading = !search || shownVenues.some((v) => results[v.id]?.refresh !== refresh);
  const failed = shownVenues.filter(
    (v) => results[v.id] && results[v.id].status.status !== "ok",
  ).length;
  function quick(kind: "today" | "tonight" | "tomorrow") {
    const defaults = defaultSearch();
    setSearch(
      kind === "today"
        ? { ...defaults, date: helsinkiDate() }
        : kind === "tonight"
          ? { date: helsinkiDate(), startTime: "17:00", endTime: "21:00" }
          : { date: addDays(helsinkiDate(), 1), startTime: "08:00", endTime: "22:00" },
    );
  }
  function toggleVenue(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((v) => v !== id) : [...current, id],
    );
  }
  const dayLabel = search
    ? new Intl.DateTimeFormat("fi-FI", {
        weekday: "long",
        day: "numeric",
        month: "numeric",
        timeZone: "Europe/Helsinki",
      }).format(new Date(`${search.date}T12:00:00Z`))
    : "Haetaan vapaita kenttiä";
  return (
    <>
      <a className="skip-link" href="#results">
        Siirry vapaisiin vuoroihin
      </a>
      <header className="site-header">
        <Link className="wordmark" href="/" aria-label="Kentälle etusivu">
          <span className="court-mark" aria-hidden="true">
            <i />
          </span>
          Kentälle<span className="brand-dot">.</span>
        </Link>
        <span className="region">TENNIS / UUSIMAA</span>
        <nav className="header-actions" aria-label="Päätoiminnot">
          <button
            className="share-button"
            onClick={async () => {
              try {
                if (navigator.share) {
                  await navigator.share({
                    title: "Kentälle — vapaat tenniskentät",
                    url: window.location.href,
                  });
                } else {
                  await navigator.clipboard.writeText(window.location.href);
                  setShareMessage("Hakusi linkki on kopioitu.");
                }
              } catch (error) {
                if (!(error instanceof DOMException && error.name === "AbortError"))
                  setShareMessage("Kopioi hakusi linkki selaimen osoiteriviltä.");
              }
            }}
          >
            Jaa haku <Arrow />
          </button>
        </nav>
      </header>
      <main className="page-shell">
        <p className="share-feedback" role="status">
          {shareMessage}
        </p>
        <section className="intro">
          <p className="eyebrow">VÄHEMMÄN ETSIMISTÄ. ENEMMÄN PELIÄ.</p>
          <h1>Missä tänään pelataan?</h1>
          <p>Vapaat tenniskentät, yhdessä paikassa.</p>
        </section>
        <div className="workspace">
          <aside className="filters" aria-label="Rajaa hakua">
            <div className="search-controls">
              <div className="filter-title">
                <h2>Milloin pelataan?</h2>
                <span aria-hidden="true">↘</span>
              </div>
              <div className="quick-choices">
                <button
                  onClick={() => quick("today")}
                  className={
                    search?.date === helsinkiDate() && search?.startTime !== "17:00" ? "active" : ""
                  }
                >
                  Tänään
                </button>
                <button
                  onClick={() => quick("tonight")}
                  className={
                    search?.date === helsinkiDate() &&
                    search?.startTime === "17:00" &&
                    search?.endTime === "21:00"
                      ? "active"
                      : ""
                  }
                >
                  Tänä iltana
                </button>
                <button
                  onClick={() => quick("tomorrow")}
                  className={search?.date === addDays(helsinkiDate(), 1) ? "active" : ""}
                >
                  Huomenna
                </button>
              </div>
              <label className="field">
                Päivä
                <input
                  type="date"
                  value={search?.date || ""}
                  min={today || undefined}
                  max={today ? addDays(today, SEARCH_DAYS) : undefined}
                  onChange={(e) =>
                    isDate(e.target.value) &&
                    e.target.value >= helsinkiDate() &&
                    e.target.value <= addDays(helsinkiDate(), SEARCH_DAYS) &&
                    setSearch((s) => ({ ...(s || defaultSearch()), date: e.target.value }))
                  }
                />
              </label>
              <div className="time-fields">
                <label className="field">
                  Aikaisintaan
                  <select
                    aria-label="Aikaisintaan"
                    value={search?.startTime || "08:00"}
                    onChange={(e) =>
                      setSearch((s) => ({
                        ...(s || defaultSearch()),
                        startTime: e.target.value,
                        endTime:
                          minutes(e.target.value) >= minutes(s?.endTime || "22:00")
                            ? "24:00"
                            : s?.endTime || "22:00",
                      }))
                    }
                  >
                    {times.slice(0, 48).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <span className="time-dash">—</span>
                <label className="field">
                  Viimeistään
                  <select
                    aria-label="Viimeistään"
                    value={search?.endTime || "22:00"}
                    onChange={(e) =>
                      setSearch((s) => ({ ...(s || defaultSearch()), endTime: e.target.value }))
                    }
                  >
                    {times
                      .filter((t) => minutes(t) > minutes(search?.startTime || "08:00"))
                      .map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                  </select>
                </label>
              </div>
              <fieldset className="duration-control">
                <legend>Pelin kesto</legend>
                <div>
                  {[60, 90, 120, 0].map((d) => (
                    <button
                      key={d}
                      aria-pressed={duration === d}
                      className={duration === d ? "active" : ""}
                      onClick={() => setDuration(d)}
                    >
                      {d ? <Duration value={d} /> : "Kaikki"}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
            <fieldset className="venue-controls">
              <legend>Missä pelataan?</legend>
              <button
                className="select-all"
                onClick={() =>
                  setSelected(selected.length === venues.length ? [] : venues.map((v) => v.id))
                }
              >
                {selected.length === venues.length ? "Tyhjennä" : "Valitse kaikki"}
              </button>
              <div className="venue-options">
                {venues.map((v) => (
                  <label
                    key={v.id}
                    className={selected.includes(v.id) ? "venue-option checked" : "venue-option"}
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(v.id)}
                      onChange={() => toggleVenue(v.id)}
                    />
                    <span>
                      {v.name}
                      <small>{v.city}</small>
                    </span>
                    <span className="venue-count">
                      {results[v.id]?.status.status === "error"
                        ? "—"
                        : results[v.id]
                          ? filtered[v.id]?.length || 0
                          : selected.includes(v.id)
                            ? "…"
                            : "—"}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="filter-note">
              Ajat Suomen aikaa.
              <br />
              Varaus tehdään aina hallin omassa palvelussa.
            </p>
          </aside>
          <section className="results" id="results" tabIndex={-1} aria-label="Vapaat vuorot">
            <div className="results-heading">
              <div>
                <p className="eyebrow date-label">{dayLabel}</p>
                <h2 aria-live="polite">
                  {count ? (
                    <>
                      <span className="live-dot" />
                      {count} vapaata vuoroa
                    </>
                  ) : loading ? (
                    "Etsitään vapaita vuoroja…"
                  ) : !selected.length ? (
                    "Valitse hallit"
                  ) : failed ? (
                    "Kaikkia vuoroja ei voitu tarkistaa"
                  ) : (
                    "Ei vapaita vuoroja"
                  )}
                </h2>
              </div>
              <button
                className="refresh-button"
                disabled={loading}
                onClick={() => {
                  setNow(Date.now());
                  setRefresh((n) => n + 1);
                }}
                aria-label="Päivitä saatavuus"
              >
                <span aria-hidden="true">↻</span>
                <span>Päivitä</span>
              </button>
            </div>
            <div className="results-toolbar">
              <span>
                {search?.startTime}–{search?.endTime} <span className="toolbar-dot">·</span>{" "}
                {duration ? <Duration value={duration} /> : "Kaikki kestot"}
                {loading && <span className="fetching"> · Tarkistetaan…</span>}
              </span>
              <label>
                Järjestys
                <select
                  aria-label="Järjestä vuorot"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="earliest">Aikaisin ensin</option>
                  <option value="price">Edullisin ensin</option>
                </select>
              </label>
            </div>
            {!selected.length && (
              <div className="empty-state">
                <h3>Valitse pelikenttäsi.</h3>
                <p>Valitse vähintään yksi halli nähdäksesi vapaat vuorot.</p>
                <button onClick={() => setSelected(venues.map((v) => v.id))}>
                  Näytä kaikki hallit
                </button>
              </div>
            )}
            {!loading && !count && !failed && selected.length > 0 && (
              <div className="empty-state">
                <span className="empty-symbol" aria-hidden="true">
                  ↗
                </span>
                <h3>Tälle haulle ei löytynyt vuoroa.</h3>
                <p>Kokeile laajempaa aikaväliä tai toista pelipäivää.</p>
                <button
                  onClick={() => {
                    setDuration(0);
                    setSearch((s) => ({
                      ...(s || defaultSearch()),
                      startTime: "00:00",
                      endTime: "24:00",
                    }));
                  }}
                >
                  Näytä koko päivän vuorot
                </button>
              </div>
            )}
            {!loading && failed > 0 && (
              <p className="availability-notice" role="status">
                {failed} hallin saatavuus jäi osittain tai kokonaan tarkistamatta. Tarkista hallien
                tiedot alta.
              </p>
            )}
            <div className="venue-grid">
              {shownVenues.map((v) => (
                <VenueCard
                  key={v.id}
                  venue={v}
                  result={results[v.id]}
                  slots={filtered[v.id] || []}
                  expanded={expanded.includes(v.id)}
                  onExpand={() =>
                    setExpanded((current) =>
                      current.includes(v.id)
                        ? current.filter((id) => id !== v.id)
                        : [...current, v.id],
                    )
                  }
                  index={venues.indexOf(v)}
                  date={search?.date || helsinkiDate()}
                  onDate={(date) => setSearch((s) => ({ ...(s || defaultSearch()), date }))}
                />
              ))}
            </div>
            <div className="booking-note">
              <span aria-hidden="true">↗</span>
              <p>
                <strong>Löydä täältä. Varaa suoraan hallilta.</strong>
                <br />
                Saatavuus voi muuttua. Lopullinen hinta ja varaus vahvistetaan varauspalvelussa.
              </p>
            </div>
          </section>
        </div>
      </main>
      <footer className="site-footer">
        <span className="footer-brand">Kentälle.</span>
        <span>Hyviä pelejä, Uusimaa.</span>
        <span>Vapaat kentät. Vähemmän välilehtiä.</span>
      </footer>
    </>
  );
}
function VenueCard({
  venue,
  result,
  slots,
  expanded,
  onExpand,
  index,
  date,
  onDate,
}: {
  date: string;
  onDate: (date: string) => void;
  venue: Venue;
  result?: Result;
  slots: CourtSlot[];
  expanded: boolean;
  onExpand: () => void;
  index: number;
}) {
  const failure = result?.status.status === "error";
  const outsideWindow = result?.status.error?.code === "unsupported_range";
  const window = result?.status.bookingWindow;
  const fallback = venueCalendarUrl(venue, date);
  const nearestDate = window && (date > window.lastDate ? window.lastDate : window.firstDate);
  const shown = expanded ? slots : slots.slice(0, 6);
  const lowest = slots.reduce((n, s) => Math.min(n, s.price ?? Infinity), Infinity);
  return (
    <article
      className={`venue-card ${failure ? "failed" : ""}`}
      style={
        {
          "--venue-accent": ["#bd573c", "#52664e", "#627699", "#8c715e"][index % 4],
        } as React.CSSProperties
      }
      aria-label={venue.name}
    >
      <header className="venue-card-header">
        <div className="venue-topline">
          <span className="venue-location">{venue.city}</span>
          <span
            className={`status-pill ${failure || result?.status.status === "partial" ? "warning" : ""}`}
          >
            {!result
              ? "Tarkistetaan"
              : outsideWindow
                ? "Ei vielä varattavissa"
                : failure
                  ? "Tarkistus epäonnistui"
                  : result?.status.status === "partial"
                    ? "Osa tarkistamatta"
                    : slots.length
                      ? `${slots.length} vapaata`
                      : "Ei vuoroja"}
          </span>
        </div>
        <h3>{venue.name}</h3>
        {Number.isFinite(lowest) && (
          <p>
            alkaen <strong>{money.format(lowest)}</strong> <span>/ vuoro</span>
          </p>
        )}
      </header>
      {result?.status.status === "partial" && (
        <p className="partial-notice" role="status">
          Osa kentistä jäi tarkistamatta. Näytämme vahvistetut vapaat vuorot.
        </p>
      )}
      {!result ? (
        <div className="skeleton-list" aria-label="Haetaan vapaita vuoroja">
          {[1, 2, 3, 4].map((i) => (
            <div className="skeleton-row" key={i}>
              <i />
              <i />
            </div>
          ))}
        </div>
      ) : failure ? (
        <div className="venue-message">
          <p>
            {errors[result.status.error?.code || ""] ||
              "Saatavuutta ei juuri nyt voitu tarkistaa. Kokeile pian uudelleen."}
          </p>
          {outsideWindow && window && (
            <p>
              Hallin varauskalenteri on avoinna {shortDate(window.firstDate)}–
              {shortDate(window.lastDate)}
            </p>
          )}
          {outsideWindow &&
            nearestDate &&
            nearestDate >= helsinkiDate() &&
            nearestDate <= addDays(helsinkiDate(), SEARCH_DAYS) && (
              <button className="window-button" onClick={() => onDate(nearestDate)}>
                Näytä {shortDate(nearestDate)} vuorot
              </button>
            )}
          <a href={fallback} target="_blank" rel="noopener noreferrer">
            Tarkista hallin kalenteri <Arrow />
          </a>
        </div>
      ) : !slots.length ? (
        <div className="venue-message">
          <p>Ei vapaita vuoroja valitulla aikavälillä ja kestolla.</p>
          <a href={fallback} target="_blank" rel="noopener noreferrer">
            Avaa hallin kalenteri <Arrow />
          </a>
        </div>
      ) : (
        <>
          {venue.provider !== "playfi" && (
            <p className="calendar-hint">
              {venue.provider === "cintoia"
                ? `${["martinmaki", "cherry"].includes(venue.id) ? "Valitse " + (venue.id === "martinmaki" ? "Martinmäki" : "Cherry Arena") + "," : "Valitse hallin kalenterista"} ${shortDate(date)}, kenttä ja aika.`
                : "Valitse kenttä ja aika hallin kalenterista."}
            </p>
          )}
          <ul className="slot-list">
            {shown.map((slot) => (
              <li key={slot.id}>
                <div className="slot-info">
                  <div className="slot-time">
                    <time dateTime={slot.start}>{helsinkiTime(slot.start)}</time>
                    <span>–{helsinkiTime(slot.end)}</span>
                  </div>
                  <div className="slot-court">
                    {slot.courtName}
                    {slot.indoor !== undefined && (
                      <span className="court-type">{slot.indoor ? "Sisä" : "Ulko"}</span>
                    )}
                  </div>
                </div>
                <div className="slot-price">
                  {slot.price === undefined ? (
                    <span className="unknown-price">Hinta hallilta</span>
                  ) : (
                    money.format(slot.price)
                  )}
                </div>
                <a
                  className="book-button"
                  href={slot.bookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${slot.bookingLinkKind === "calendar" ? "Avaa kalenteri" : "Varaa"}: ${venue.name}, ${shortDate(date)} ${slot.courtName}, ${helsinkiTime(slot.start)}–${helsinkiTime(slot.end)} (uusi välilehti)`}
                >
                  {slot.bookingLinkKind === "calendar" ? "Kalenteri" : "Varaa"} <Arrow />
                </a>
              </li>
            ))}
          </ul>
          {slots.length > 6 && (
            <button className="show-more" onClick={onExpand} aria-expanded={expanded}>
              {expanded ? "Näytä vähemmän" : `Näytä kaikki ${slots.length} vuoroa`}{" "}
              <span aria-hidden="true">{expanded ? "−" : "+"}</span>
            </button>
          )}
        </>
      )}
      {result?.status.fetchedAt && (
        <p className="checked-at">
          Tarkistettu {helsinkiTime(result.status.fetchedAt)}{" "}
          <span>
            · Hallin varauspalvelu <Arrow />
          </span>
        </p>
      )}
    </article>
  );
}
