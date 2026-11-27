import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  RotateCw,
  Search,
  Square,
  X,
} from 'lucide-react';
import { GeoPoint } from '../utils/geolocation';
import {
  DestinationPlace,
  RouteOption,
  formatDistance,
  formatDuration,
  pickFastestRouteId,
  pickShortestRouteId,
} from '../utils/routing';

interface RoutePanelProps {
  livePosition: GeoPoint | null;
  query: string;
  onQueryChange: (nextQuery: string) => void;
  onSearchSubmit: () => void;
  searchResults: DestinationPlace[];
  isSearching: boolean;
  searchError: string | null;
  hasSearched: boolean;
  searchValidationHint: string | null;
  onRetrySearch: () => void;
  destination: DestinationPlace | null;
  onSelectDestination: (place: DestinationPlace) => void;
  isPickMode: boolean;
  onTogglePickMode: () => void;
  routes: RouteOption[];
  selectedRouteId: string | null;
  isRouting: boolean;
  routeError: string | null;
  tripActive: boolean;
  onSelectRoute: (routeId: string) => void;
  onToggleTrip: () => void;
  onSimulateStop?: () => void;
  onRecalculate: () => void;
  onRetryRoute: () => void;
  onClear: () => void;
}

export function RoutePanel({
  livePosition,
  query,
  onQueryChange,
  onSearchSubmit,
  searchResults,
  isSearching,
  searchError,
  hasSearched,
  searchValidationHint,
  onRetrySearch,
  destination,
  onSelectDestination,
  isPickMode,
  onTogglePickMode,
  routes,
  selectedRouteId,
  isRouting,
  routeError,
  tripActive,
  onSelectRoute,
  onToggleTrip,
  onSimulateStop,
  onRecalculate,
  onRetryRoute,
  onClear,
}: RoutePanelProps) {
  const [mobileCollapsed, setMobileCollapsed] = useState<boolean>(false);

  const hasGpsFix = livePosition !== null;
  const hasSelectedRoute = routes.length > 0 && selectedRouteId !== null;
  const shortestId = pickShortestRouteId(routes);
  const fastestId = pickFastestRouteId(routes);

  const hasClearableState =
    Boolean(destination) ||
    routes.length > 0 ||
    searchResults.length > 0 ||
    query.trim().length > 0 ||
    isPickMode ||
    Boolean(searchError) ||
    Boolean(routeError);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!hasGpsFix) return;
    onSearchSubmit();
  };

  return (
    <section
      aria-label="Route planner"
      data-testid="route-panel"
      className="pointer-events-auto fixed bottom-[72px] left-3 right-[76px] z-[1000] max-h-[46dvh] overflow-y-auto rounded-xl border border-slate-200/90 bg-white/95 p-2.5 sm:p-3 shadow-sm backdrop-blur-md sm:static sm:z-auto sm:w-[328px] sm:max-h-[calc(100dvh-230px)]"
    >
      {/* 1. From: Live location row + mobile collapse toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="font-medium text-slate-500 whitespace-nowrap">
            From:
          </span>
          {hasGpsFix ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-900">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                aria-hidden="true"
              />
              <span className="truncate">Your live location</span>
            </span>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-amber-700">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-amber-400"
                aria-hidden="true"
              />
              <span className="truncate">Waiting for GPS…</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {tripActive && (
            <span
              data-testid="trip-active-badge"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 whitespace-nowrap"
            >
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-600"
                aria-hidden="true"
              />
              Trip active
            </span>
          )}

          <button
            type="button"
            onClick={() => setMobileCollapsed((prev) => !prev)}
            aria-expanded={!mobileCollapsed}
            aria-label={mobileCollapsed ? 'Expand route panel' : 'Collapse route panel'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:hidden focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            {mobileCollapsed ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div className={`${mobileCollapsed ? 'hidden sm:block' : 'block'} mt-2 space-y-2 sm:mt-2.5 sm:space-y-2.5`}>
        {/* 2. To: search input + Search button */}
        <form onSubmit={handleSubmit} className="space-y-1.5">
          <label
            htmlFor="route-destination-input"
            className="block text-[11px] font-medium text-slate-500"
          >
            To
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="route-destination-input"
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              disabled={!hasGpsFix}
              placeholder={
                hasGpsFix
                  ? 'Search destination in Bengaluru…'
                  : 'Waiting for GPS fix…'
              }
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
            />
            <button
              type="submit"
              disabled={!hasGpsFix || isSearching}
              aria-label="Search destination"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap"
            >
              {isSearching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Search</span>
            </button>
          </div>

          {!hasGpsFix && (
            <p className="text-[11px] text-slate-500">
              Enable GPS to search or pick a destination.
            </p>
          )}
          {hasGpsFix && searchValidationHint && (
            <p className="text-[11px] text-amber-700">{searchValidationHint}</p>
          )}
        </form>

        {/* 4. Pick on map toggle + hint */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onTogglePickMode}
            disabled={!hasGpsFix}
            aria-pressed={isPickMode}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 whitespace-nowrap ${
              isPickMode
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Pick on map</span>
          </button>

          {destination && !isPickMode && (
            <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-slate-600">
              <MapPin className="h-3 w-3 shrink-0 text-rose-600" aria-hidden="true" />
              <span className="truncate font-medium">{destination.name}</span>
            </span>
          )}
        </div>

        {isPickMode && (
          <p className="rounded-lg border border-blue-100 bg-blue-50/70 px-2.5 py-1.5 text-[11px] font-medium text-blue-800">
            Tap the map to choose destination (Esc to cancel)
          </p>
        )}

        {/* Search Error */}
        {searchError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{searchError}</span>
            </div>
            <button
              type="button"
              onClick={onRetrySearch}
              className="shrink-0 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100"
            >
              Retry
            </button>
          </div>
        )}

        {/* 3. Search Results (up to 5) */}
        {searchResults.length > 0 && (
          <ul
            aria-label="Destination search results"
            className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white"
          >
            {searchResults.slice(0, 5).map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  onClick={() => onSelectDestination(place)}
                  className="w-full px-2.5 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                >
                  <p className="truncate text-xs font-medium text-slate-900">
                    {place.name}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {place.displayName}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}

        {hasSearched &&
          !isSearching &&
          !searchError &&
          searchResults.length === 0 && (
            <p className="text-xs text-slate-500">
              No places found in Bengaluru
            </p>
          )}

        {/* Routing spinner */}
        {isRouting && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none text-blue-600" aria-hidden="true" />
            <span>Calculating route…</span>
          </div>
        )}

        {/* Route error */}
        {routeError && !isRouting && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{routeError}</span>
            </div>
            <button
              type="button"
              onClick={onRetryRoute}
              className="shrink-0 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100"
            >
              Retry
            </button>
          </div>
        )}

        {/* 5. Route Summary Rows */}
        {routes.length > 0 && (
          <div className="space-y-1.5" aria-label="Route options">
            {routes.map((route) => {
              const isSelected = route.id === selectedRouteId;
              const isShortest = route.id === shortestId;
              const isFastest = route.id === fastestId;

              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => onSelectRoute(route.id)}
                  aria-pressed={isSelected}
                  className={`flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/70 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-baseline gap-1.5 text-xs font-mono-tabular whitespace-nowrap">
                    <span className="font-semibold text-slate-900">
                      {formatDistance(route.distanceMeters)}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-600">
                      {formatDuration(route.durationSeconds)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isShortest && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-blue-800">
                        Shortest
                      </span>
                    )}
                    {isFastest && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-800">
                        Fastest
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* 6. Trip Controls + Recalculate & Clear Buttons */}
        {hasSelectedRoute && (
          <div className="space-y-1.5 border-t border-slate-100 pt-2">
            <button
              key={tripActive ? 'end-trip' : 'start-trip'}
              type="button"
              onClick={onToggleTrip}
              className={`inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap ${
                tripActive
                  ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : 'bg-blue-600 text-white hover:bg-blue-700'
              }`}
            >
              {tripActive ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>End trip</span>
                </>
              ) : (
                <>
                  <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start trip</span>
                </>
              )}
            </button>

            {import.meta.env.DEV && tripActive && onSimulateStop && (
              <button
                type="button"
                onClick={onSimulateStop}
                disabled={!hasGpsFix}
                className="inline-flex h-8 w-full items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 whitespace-nowrap"
              >
                Simulate stop
              </button>
            )}
          </div>
        )}

        {(destination || hasClearableState) && (
          <div className="flex items-center gap-2 border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={onRecalculate}
              disabled={!destination || !hasGpsFix || isRouting}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 whitespace-nowrap"
            >
              <RotateCw className="h-3 w-3" aria-hidden="true" />
              <span>Recalculate</span>
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={!hasClearableState}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
