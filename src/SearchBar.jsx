import { useContext, useEffect, useRef, useState } from "react";
import './SearchBar.css'
import searchIcon from "./assets/images/icon-search.svg"
import { getCountryCapitals, WeatherContext } from "./WeatherContext";

const RECENT_SEARCHES_KEY = "recentCities";
const MIN_CITY_POPULATION = 1000;
const CITY_FEATURE_RANK = {
  PPLC: 0,
  PPLA: 1,
  PPLA2: 2,
  PPLA3: 3,
  PPLA4: 4,
  PPLA5: 5,
  PPLG: 6,
  PPLS: 7,
  PPL: 8,
  PPLX: 9,
  PPLL: 10,
};
const reverseGeocodeCache = new Map();

function normalizePlaceName(name) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchesPlaceName(name, query) {
  const normalizedName = normalizePlaceName(name);
  const normalizedQuery = normalizePlaceName(query);
  return (
    normalizedName === normalizedQuery ||
    normalizedName.replace(/\s+(city|town|village|ward|district)$/, "") === normalizedQuery
  );
}

async function reverseGeocode(latitude, longitude, signal) {
  const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
  if (reverseGeocodeCache.has(cacheKey)) {
    return reverseGeocodeCache.get(cacheKey);
  }

  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=jsonv2&addressdetails=1&zoom=8&accept-language=en`,
    { signal }
  );
  if (!response.ok) {
    throw new Error(`Location lookup failed (${response.status})`);
  }

  const place = await response.json();
  reverseGeocodeCache.set(cacheKey, place);
  return place;
}

function SearchBar() {
  const [text, setText] = useState("");
  const [searchError, setSearchError] = useState(null);
  const [suggestionResult, setSuggestionResult] = useState({ query: "", locations: [] });
  const [suggestionError, setSuggestionError] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedSuggestion, setSelectedSuggestion] = useState(null);
  const [recentSearches, setRecentSearches] = useState(() => {
    const storedSearches = JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY) || "[]");
    return Array.isArray(storedSearches)
      ? storedSearches
          .filter((search) => typeof search.query === "string" && typeof search.label === "string")
          .slice(0, 4)
      : [];
  });
  const searchBarRef = useRef(null);
  const { searchCity } = useContext(WeatherContext);
  const query = text.trim();

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (!searchBarRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    if (!isOpen || query.length < 2) {
      return () => controller.abort();
    }

    const timeoutId = setTimeout(async () => {
      try {
        const countryCapitalsRequest = getCountryCapitals()
          .then((countries) => ({ countries, error: null }))
          .catch((error) => ({ countries: null, error }));
        const [response, countryLookup] = await Promise.all([
          fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=20&language=en&format=json`,
            { signal: controller.signal }
          ),
          countryCapitalsRequest,
        ]);
        if (!response.ok) {
          throw new Error(`City suggestions failed (${response.status})`);
        }

        const data = await response.json();
        const normalizedQuery = normalizePlaceName(query);
        const matchingCountry = countryLookup.countries?.find(
          (country) => normalizePlaceName(country.name) === normalizedQuery
        );
        if (matchingCountry?.capital) {
          const countryName =
            matchingCountry.iso2?.toUpperCase() === "HK" ? "China" : matchingCountry.name;
          const label = `${matchingCountry.capital}, ${countryName}`;
          if (!controller.signal.aborted) {
            setSuggestionResult({
              query,
              locations: [{
                name: matchingCountry.capital,
                country: countryName,
                label,
                query: label,
              }],
            });
            setSuggestionError(null);
          }
          return;
        }

        const inputPlaceName = normalizePlaceName(query.split(",")[0]);
        const candidates = (data.results || [])
          .filter(
            (place) =>
              CITY_FEATURE_RANK[place.feature_code] !== undefined &&
              place.feature_code !== "RUR" &&
              place.name &&
              place.country_code &&
              Number.isFinite(place.population) &&
              place.population >= MIN_CITY_POPULATION
          )
          .sort((left, right) => {
            const leftExact = matchesPlaceName(left.name, inputPlaceName);
            const rightExact = matchesPlaceName(right.name, inputPlaceName);
            if (leftExact !== rightExact) {
              return leftExact ? -1 : 1;
            }

            const populationDifference = (right.population || 0) - (left.population || 0);
            if (populationDifference !== 0) {
              return populationDifference;
            }
            return CITY_FEATURE_RANK[left.feature_code] - CITY_FEATURE_RANK[right.feature_code];
          });

        const seenLabels = new Set();
        const citySuggestions = [];
        let reverseLookupsMade = 0;
        for (const candidate of candidates) {
          if (citySuggestions.length === 4) {
            break;
          }

          const needsParentCity = ["PPLX", "PPLL"].includes(candidate.feature_code);
          const needsCountry = !candidate.country;
          let reversedPlace;
          if (needsParentCity || needsCountry) {
            const cacheKey = `${candidate.latitude.toFixed(3)},${candidate.longitude.toFixed(3)}`;
            if (!reverseGeocodeCache.has(cacheKey) && reverseLookupsMade > 0) {
              continue;
            }
            if (!reverseGeocodeCache.has(cacheKey)) {
              reverseLookupsMade += 1;
            }
            reversedPlace = await reverseGeocode(
              candidate.latitude,
              candidate.longitude,
              controller.signal
            );
          }

          const reversedAddress = reversedPlace?.address;
          const name = needsParentCity
            ? reversedAddress?.city ||
              reversedAddress?.town ||
              reversedAddress?.village ||
              reversedAddress?.municipality ||
              reversedPlace?.name
            : candidate.name;
          const country = candidate.country || reversedAddress?.country;
          if (!name || !country) {
            continue;
          }

          const label = `${name}, ${country}`;
          const normalizedLabel = normalizePlaceName(label);
          if (seenLabels.has(normalizedLabel)) {
            continue;
          }
          seenLabels.add(normalizedLabel);
          citySuggestions.push({
            name,
            country,
            label,
            query: label,
            matchesQuery:
              normalizePlaceName(candidate.name).startsWith(inputPlaceName) ||
              matchesPlaceName(candidate.name, inputPlaceName),
            latitude: needsParentCity
              ? Number(reversedPlace.lat)
              : candidate.latitude,
            longitude: needsParentCity
              ? Number(reversedPlace.lon)
              : candidate.longitude,
            timezone: candidate.timezone,
            admin1: candidate.admin1,
          });
        }

        if (!controller.signal.aborted) {
          setSuggestionResult({ query, locations: citySuggestions });
          setSuggestionError(
            countryLookup.error
              ? {
                  query,
                  message: "Country capital lookup failed. Showing city matches instead.",
                }
              : null
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setSuggestionError({
            query,
            message: "Unable to load city suggestions. Please try again.",
          });
        }
      }
    }, 350);

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isOpen, query]);

  const submitSearch = async (searchInput = query) => {
    if (
      typeof searchInput === "string" &&
      selectedSuggestion?.query === searchInput
    ) {
      searchInput = selectedSuggestion;
    }

    const hasCoordinates =
      searchInput &&
      typeof searchInput === "object" &&
      Number.isFinite(searchInput.latitude) &&
      Number.isFinite(searchInput.longitude);
    const searchQuery =
      typeof searchInput === "string"
        ? searchInput.trim()
        : searchInput.query;
    if (!searchQuery) {
      return;
    }

    let searchTarget = hasCoordinates ? searchInput : searchQuery;
    if (typeof searchTarget === "string" && suggestionResult.query.toLowerCase() === searchQuery.toLowerCase()) {
      const searchParts = searchQuery.split(",").map((part) => normalizePlaceName(part));
      searchTarget = suggestionResult.locations.find((location) => {
        if (!matchesPlaceName(location.name, searchParts[0])) {
          return false;
        }
        return searchParts.slice(1).every((part) =>
          [location.admin1, location.country].some(
            (placeName) => placeName && normalizePlaceName(placeName) === part
          )
        );
      }) || suggestionResult.locations.find((location) => location.matchesQuery) || searchInput;
    }

    setSearchError(null);
    try {
      const location = await searchCity(searchTarget);
      if (location) {
        const updatedSearches = [
          location,
          ...recentSearches.filter(
            (search) => search.query.toLowerCase() !== location.query.toLowerCase()
          ),
        ].slice(0, 4);
        setRecentSearches(updatedSearches);
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updatedSearches));
        setText("");
        setSelectedSuggestion(null);
      }
      setIsOpen(false);
    } catch {
      setSearchError("Unable to search for this city. Please try again.");
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && query) {
      void submitSearch();
    } else if (event.key === "Escape") {
      setIsOpen(false);
    }
  };

  const selectLocation = (location) => {
    setText(location.query || location.label);
    setSelectedSuggestion(location);
    setIsOpen(false);
  };

  const currentSuggestions = suggestionResult.query === query ? suggestionResult.locations : [];
  const currentSuggestionError =
    suggestionError?.query === query ? suggestionError.message : null;
  const isLoadingSuggestions =
    isOpen && query.length >= 2 && suggestionResult.query !== query && !currentSuggestionError;

  return (
    <div className="searchBar" ref={searchBarRef}>
      <div className='SearchBarInput' onClick={() => setIsOpen(true)}>
        <img className='searchIcon' src={searchIcon} alt="" />
        <input
          className='SearchBarText'
          type="text"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setSelectedSuggestion(null);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder='Search for a place...'
          aria-label="Search for a city"
          aria-autocomplete="list"
          aria-controls="city-suggestions"
          aria-expanded={isOpen}
        />
      </div>
      {isOpen && (
        <div className="searchSuggestions" id="city-suggestions">
          {query.length === 0 && recentSearches.length === 0 && (
            <div className="searchSuggestionMessage">No recent searches</div>
          )}
          {query.length === 1 && (
            <div className="searchSuggestionMessage">Type at least 2 characters</div>
          )}
          {query.length >= 2 && isLoadingSuggestions && (
            <div className="searchSuggestionMessage">Searching cities...</div>
          )}
          {query.length >= 2 && currentSuggestionError && (
            <div className="searchSuggestionMessage" role="alert">{currentSuggestionError}</div>
          )}
          {query.length >= 2 && !isLoadingSuggestions && !currentSuggestionError && currentSuggestions.length === 0 && (
            <div className="searchSuggestionMessage">No matching cities</div>
          )}
          {(query ? currentSuggestions : recentSearches).length > 0 && (
            <ul className="searchSuggestionList">
              {(query ? currentSuggestions : recentSearches).map((location) => (
                <li key={`${location.label}-${location.query}`}>
                  <button
                    className="searchSuggestionOption"
                    type="button"
                    onClick={() => selectLocation(location)}
                  >
                    {location.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <button className='SearchBarButton' type="button" onClick={() => void submitSearch()}>
        Search
      </button>
      {searchError && <div role="alert">{searchError}</div>}
    </div>
  )
}

export default SearchBar;
