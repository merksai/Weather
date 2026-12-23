const cityForm = document.getElementById("city-form");
const cityInput = document.getElementById("city-input");
const suggestions = document.getElementById("suggestions");
const cityHint = document.getElementById("city-hint");
const cityError = document.getElementById("city-error");
const locationName = document.getElementById("location-name");
const weatherStatus = document.getElementById("weather-status");
const defaultHint = cityHint.textContent;
const forecast = document.getElementById("forecast");
const searchPanel = document.querySelector(".search-panel");
const manualLocation = document.getElementById("manual-location");
const cityList = document.getElementById("city-list");
const refreshButton = document.getElementById("refresh");

let selectedCity = null;
let activeCity = null;
let locations = [];
let searchTimer;
let searchController;
let forecastController;

function restoreLocations() {
    try {
        const saved = JSON.parse(localStorage.getItem("weather-state"));
        if (!Array.isArray(saved?.locations)) {
            return;
        }

        locations = saved.locations.filter(city =>
            city && (city.id === "current" || Number.isInteger(city.id) && city.id > 0) &&
            typeof city.name === "string" && city.name.trim() &&
            Number.isFinite(city.latitude) && Math.abs(city.latitude) <= 90 &&
            Number.isFinite(city.longitude) && Math.abs(city.longitude) <= 180
        );
        locations = locations.filter((city, index) =>
            locations.findIndex(item => item.id === city.id) === index
        );
        activeCity = locations.find(city => city.id === saved.activeCityId) || locations[0] || null;
    } catch {
        locations = [];
        activeCity = null;
    }
}

function saveLocations() {
    try {
        localStorage.setItem("weather-state", JSON.stringify({
            locations: locations,
            activeCityId: activeCity.id
        }));
    } catch {
        return;
    }
}

function cityLabel(city) {
    const parts = [city.name];
    if (city.admin1 && city.admin1 !== city.name) {
        parts.push(city.admin1);
    }
    if (city.country) {
        parts.push(city.country);
    }
    return parts.join(", ").replaceAll("\u0451", "е").replaceAll("\u0401", "Е");
}

function clearSuggestions() {
    suggestions.replaceChildren();
    suggestions.hidden = true;
}

function showCityError(message) {
    cityError.textContent = message;
    cityError.hidden = !message;
    cityInput.setAttribute("aria-invalid", message ? "true" : "false");
}

function renderCityList() {
    cityList.replaceChildren();

    for (const city of locations) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "city-button";
        button.textContent = city.name;
        button.dataset.id = String(city.id);
        button.setAttribute("aria-pressed", city.id === activeCity?.id ? "true" : "false");
        button.addEventListener("click", () => selectCity(city));
        cityList.append(button);
    }
}

function selectCity(city) {
    activeCity = city;
    for (const button of cityList.children) {
        button.setAttribute("aria-pressed", button.dataset.id === String(city.id) ? "true" : "false");
    }
    saveLocations();
    loadForecast(city);
}

function addLocation(city) {
    const existingCity = locations.find(location => location.id === city.id);
    if (existingCity) {
        selectCity(existingCity);
        return;
    }

    locations.push(city);
    renderCityList();
    selectCity(city);
}

cityInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchController?.abort();
    selectedCity = null;
    clearSuggestions();
    showCityError("");
    cityHint.textContent = defaultHint;

    const query = cityInput.value.trim();
    if (query.length < 2) {
        return;
    }

    cityHint.textContent = "Ищем города...";
    searchTimer = setTimeout(() => searchCities(query), 350);
});

async function searchCities(query) {
    const controller = new AbortController();
    searchController = controller;

    try {
        const url = "https://geocoding-api.open-meteo.com/v1/search?name=" +
            encodeURIComponent(query) + "&count=5&language=ru";
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
            throw new Error();
        }

        const data = await response.json();
        if (controller.signal.aborted) {
            return;
        }

        const cities = (data.results || []).filter(city =>
            city.feature_code?.startsWith("PPL")
        );

        if (cities.length === 0) {
            cityHint.textContent = defaultHint;
            showCityError("Город не найден. Проверьте название.");
            return;
        }

        for (const city of cities) {
            const item = document.createElement("li");
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = cityLabel(city);
            button.addEventListener("click", () => {
                selectedCity = city;
                cityInput.value = cityLabel(city);
                clearSuggestions();
                showCityError("");
                cityHint.textContent = "Город выбран. Нажмите «Добавить».";
                cityInput.focus();
            });
            item.append(button);
            suggestions.append(item);
        }

        suggestions.hidden = false;
        cityHint.textContent = "Выберите город из списка.";
    } catch (error) {
        if (error.name === "AbortError") {
            return;
        }
        cityHint.textContent = defaultHint;
        showCityError("Не удалось загрузить города. Проверьте соединение и попробуйте снова.");
    }
}

cityForm.addEventListener("submit", event => {
    event.preventDefault();

    if (!selectedCity) {
        showCityError("Выберите существующий город из списка.");
        cityInput.focus();
        return;
    }

    addLocation({
        id: selectedCity.id,
        name: cityLabel(selectedCity),
        latitude: selectedCity.latitude,
        longitude: selectedCity.longitude
    });
    cityInput.value = "";
    selectedCity = null;
    clearSuggestions();
    showCityError("");
    cityHint.textContent = defaultHint;
});

async function loadForecast(city) {
    forecastController?.abort();
    const controller = new AbortController();
    forecastController = controller;
    refreshButton.disabled = true;
    locationName.textContent = city.name;
    forecast.replaceChildren();
    weatherStatus.className = "";
    weatherStatus.textContent = "Загружаем прогноз...";

    try {
        const params = new URLSearchParams({
            latitude: city.latitude,
            longitude: city.longitude,
            daily: "weather_code,temperature_2m_max,temperature_2m_min",
            timezone: "auto",
            forecast_days: 3
        });
        const response = await fetch("https://api.open-meteo.com/v1/forecast?" + params, {
            signal: controller.signal,
            cache: "no-store"
        });
        if (!response.ok) {
            throw new Error();
        }

        const data = await response.json();
        if (controller.signal.aborted) {
            return;
        }

        const daily = data.daily;
        if (!daily || !Array.isArray(daily.time) || daily.time.length !== 3) {
            throw new Error();
        }

        for (let i = 0; i < 3; i++) {
            if (!Number.isFinite(daily.temperature_2m_max?.[i]) ||
                !Number.isFinite(daily.temperature_2m_min?.[i]) ||
                !Number.isFinite(daily.weather_code?.[i])) {
                throw new Error();
            }
        }

        renderForecast(daily);
        weatherStatus.textContent = "Прогноз загружен.";
    } catch {
        if (controller.signal.aborted) {
            return;
        }
        forecast.replaceChildren();
        weatherStatus.className = "error";
        weatherStatus.textContent = "Не удалось загрузить прогноз. Проверьте соединение и попробуйте снова.";
    } finally {
        if (!controller.signal.aborted) {
            refreshButton.disabled = false;
        }
    }
}

function renderForecast(daily) {
    for (let i = 0; i < 3; i++) {
        const card = document.createElement("article");
        card.className = "day-card";

        const title = document.createElement("h3");
        title.textContent = dayNames[i];

        const date = document.createElement("time");
        date.className = "forecast-date";
        date.dateTime = daily.time[i];
        date.textContent = new Date(daily.time[i] + "T12:00:00").toLocaleDateString("ru-RU", {
            day: "numeric",
            month: "long"
        });

        const description = document.createElement("p");
        description.className = "weather-description";
        description.textContent = weatherDescriptions[daily.weather_code[i]] || "Описание недоступно";

        const temperature = document.createElement("p");
        temperature.className = "temperature";
        const label = document.createElement("span");
        label.className = "temperature-label";
        label.textContent = "Макс.";
        temperature.append(label, Math.round(daily.temperature_2m_max[i]) + " °C");

        const minimum = document.createElement("p");
        minimum.className = "minimum";
        minimum.textContent = "Мин. " + Math.round(daily.temperature_2m_min[i]) + " °C";

        card.append(title, date, description, temperature, minimum);
        forecast.append(card);
    }
}

function showCityForm(message) {
    searchPanel.hidden = false;
    manualLocation.hidden = true;
    if (message) {
        locationName.textContent = "Выберите город";
        weatherStatus.textContent = message;
        cityInput.focus();
    }
}

manualLocation.addEventListener("click", () => {
    showCityForm("Выберите город из списка.");
});

function requestLocation() {
    if (!navigator.geolocation) {
        showCityForm("Местоположение недоступно. Выберите город вручную.");
        return;
    }

    locationName.textContent = "Текущее местоположение";
    weatherStatus.textContent = "Определяем местоположение...";

    navigator.geolocation.getCurrentPosition(position => {
        if (activeCity) {
            return;
        }

        showCityForm();
        addLocation({
            id: "current",
            name: "Текущее местоположение",
            latitude: position.coords.latitude,
            longitude: position.coords.longitude
        });
    }, error => {
        if (activeCity) {
            return;
        }
        showCityForm(geolocationErrors[error.code] || geolocationErrors[2]);
    }, { timeout: 10000 });
}

refreshButton.addEventListener("click", () => {
    if (activeCity) {
        loadForecast(activeCity);
    }
});

restoreLocations();
if (activeCity) {
    showCityForm();
    renderCityList();
    selectCity(activeCity);
} else {
    requestLocation();
}
