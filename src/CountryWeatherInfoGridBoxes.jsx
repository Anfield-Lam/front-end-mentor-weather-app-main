import { useContext, useState, useEffect } from "react"
import "./CountryWeatherInfoGridBoxes.css"
import SunnyIcon from "./assets/images/icon-sunny.webp"
import StormIcon from "./assets/images/icon-storm.webp"
import RainIcon from "./assets/images/icon-rain.webp"
import SnowIcon from "./assets/images/icon-snow.webp"
import FogIcon from "./assets/images/icon-fog.webp"
import CloudyIcon from "./assets/images/icon-overcast.webp"
import PartlyCloudyIcon from "./assets/images/icon-partly-cloudy.webp"
import DrizzleIcon from "./assets/images/icon-drizzle.webp"
import tzlookup from "tz-lookup";
import { WeatherContext } from "./WeatherContext";

function CountryWeatherInfoGridBoxes() {

  const weatherCodeMapping = {
    0: SunnyIcon,
    1: SunnyIcon,
    2: PartlyCloudyIcon,
    3: CloudyIcon,
    45: FogIcon,
    48: FogIcon,
    51: DrizzleIcon,
    53: DrizzleIcon,
    55: DrizzleIcon,
    56: DrizzleIcon,
    57: DrizzleIcon,
    61: RainIcon,
    63: RainIcon,
    65: RainIcon,
    66: RainIcon,
    67: RainIcon,
    71: SnowIcon,
    73: SnowIcon,
    75: SnowIcon,
    77: SnowIcon,
    80: RainIcon,
    81: RainIcon,
    82: RainIcon,
    85: SnowIcon,
    86: SnowIcon,
    95: StormIcon,
    96: StormIcon,
    97: StormIcon,
    99: StormIcon
  }
  const [data, setData] = useState(null);
  const [cityName, setCityName] = useState(null);
  const [loadedRequest, setLoadedRequest] = useState(null);
  const [error, setError] = useState(null);
  const { unit, savedCity, selectedLocation, noResult, setNoResult } = useContext(WeatherContext) // false => metric, true => imperial
  const requestKey = JSON.stringify([
    unit,
    savedCity,
    selectedLocation?.latitude,
    selectedLocation?.longitude,
    selectedLocation?.label,
  ]);
  const loading = loadedRequest !== requestKey;

  useEffect(() => {
    let cancelled = false;

    async function loadWeather() {
      try {
        let city;
        if (selectedLocation) {
          city = {
            lat: selectedLocation.latitude,
            lon: selectedLocation.longitude,
            label: selectedLocation.label,
          };
        } else {
          const locationResponse = await fetch(
            `https://nominatim.openstreetmap.org/search?q=${savedCity}&format=jsonv2&addressdetails=1`
          );
          if (!locationResponse.ok) {
            throw new Error(`Location lookup failed (${locationResponse.status})`);
          }
          const cities = await locationResponse.json();
          city = cities[0];
        }

        if (!city) {
          if (!cancelled) {
            setNoResult(true);
            setLoadedRequest(requestKey);
          }
          return;
        }

        const address = city.address;
        const locality =
          city.label ||
          address?.city ||
          address?.town ||
          address?.village ||
          address?.municipality ||
          address?.hamlet ||
          city.name ||
          city.display_name.split(",")[0].trim();
        const country = address?.country;
        const nextCityName = country && !city.label ? `${locality}, ${country}` : locality;
        const timezoneId = tzlookup(city.lat, city.lon);
        const unitParams = unit
          ? "&temperature_unit=fahrenheit&windspeed_unit=mph&precipitation_unit=inch"
          : "";
        const weatherResponse = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&forecast_days=1&current=temperature,apparent_temperature,relativehumidity_2m,windspeed_10m,precipitation,weather_code&timezone=${timezoneId}${unitParams}`
        );
        if (!weatherResponse.ok) {
          throw new Error(`Weather request failed (${weatherResponse.status})`);
        }
        const forecastData = await weatherResponse.json();

        if (!cancelled) {
          setCityName(nextCityName);
          setData(forecastData);
          setError(null);
          setNoResult(false);
          setLoadedRequest(requestKey);
        }
      } catch (requestError) {
        if (!cancelled) {
          setError(requestError.message);
          setNoResult(false);
          setLoadedRequest(requestKey);
        }
      }
    }

    loadWeather();
    return () => {
      cancelled = true;
    };
  }, [unit, savedCity, selectedLocation, setNoResult, requestKey]);

  const date = new Date();
  const today = date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });

  if (loading) {
    return <div className="loading" role="status" aria-live="polite">
      <div className="big">
        <div className="loadingContent">
          <div className="loadingDots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="loadingText">Loading...</div>
        </div>
      </div>
      <div className="fourBox">
        <div className="box feelsLike">
          <div className="feelsLikeText text">Feels Like</div>
          <div className="feelsLikeTemperature data">-</div>
        </div>
        <div className="box humidity">
          <div className="humidityText text">Humidity</div>
          <div className="humidityPercentage data">-</div>
        </div>
        <div className="box wind">
          <div className="windText text">Wind</div>
          <div className="windSpeed data">-</div>
        </div>
        <div className="box precipitation">
          <div className="precipitationText text">Precipitation</div>
          <div className="precipitationHeight data">-</div>
        </div>
      </div>
    </div>;
  } else if (noResult) {
    return <div className="noResult">No search results found!</div>;
  } else if (error) {
    return <div className="weatherError" role="alert">{`Unable to load weather: ${error}`}</div>;
  }

  return (
    <div className="countryWeatherInfoGridBoxes">
      <div className="big">
        <div className="countryDayInfo">
          <div className="specificCountry">{cityName}</div>
          <div className="specificDay">{today}</div>
        </div>
        <div className="countryTemperatureInfo">
          <img src={weatherCodeMapping[data?.current?.weather_code]} className="Icon"/>
          <div className="countryTemperature">{data?.current?.temperature}°</div>
        </div>
      </div>
      <div className="fourBox">
        <div className="box feelsLike">
          <div className="feelsLikeText text">Feels Like</div>
          <div className="feelsLikeTemperature data">{data?.current?.apparent_temperature}°</div>
        </div>
        <div className="box humidity">
          <div className="humidityText text">Humidity</div>
          <div className="humidityPercentage data">{data?.current?.relativehumidity_2m}%</div>
        </div>
        <div className="box wind">
          <div className="windText text">Wind</div>
          <div className="windSpeed data">{data?.current?.windspeed_10m} {data?.current_units?.windspeed_10m}</div>
        </div>
        <div className="box precipitation">
          <div className="precipitationText text">Precipitation</div>
          <div className="precipitationHeight data">{data?.current?.precipitation} {data?.current_units?.precipitation}</div>
        </div>
      </div>
    </div>
  )
}

export default CountryWeatherInfoGridBoxes;