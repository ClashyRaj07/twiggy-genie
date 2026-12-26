import { type City, type Profile, profileSchema, type SearchResult, searchResultSchema } from "@twiggy/shared";
import { z } from "zod";
import { getFromApi } from "@/server/commerce-api";

export type GenieContext = {
  profile: Profile;
  mealTime: string;
  localTime: string;
  weather: string | null;
  nearby: { cuisines: string[]; highlights: string[] };
};

const HIGHLIGHTS = 8;

// Approximate centres, only for the weather lookup.
const CITY_COORDINATES: Record<City, { latitude: number; longitude: number }> = {
  Bengaluru: { latitude: 12.97, longitude: 77.59 },
  Mumbai: { latitude: 19.08, longitude: 72.88 },
  Delhi: { latitude: 28.61, longitude: 77.21 },
  Hyderabad: { latitude: 17.39, longitude: 78.49 },
  Chennai: { latitude: 13.08, longitude: 80.27 },
  Pune: { latitude: 18.52, longitude: 73.86 },
};

const weatherSchema = z.object({ current: z.object({ temperature_2m: z.number(), weather_code: z.number() }) });

// WMO weather codes, as Open-Meteo reports them, grouped into words a food suggestion can use.
const WEATHER_WORDS: [maxCode: number, words: string][] = [
  [0, "clear sky"],
  [3, "partly cloudy"],
  [48, "foggy"],
  [57, "drizzle"],
  [67, "rain"],
  [77, "snow"],
  [82, "rain showers"],
  [99, "thunderstorms"],
];

// What Genie knows at the start of every turn: the user's current profile, what is open near them, the time of day in
// India and the weather in their city. Read fresh each turn, so a profile change applies immediately.
export async function loadContext(token: string, now = new Date()): Promise<GenieContext> {
  const [profile, nearby] = await Promise.all([
    getFromApi("/users/me", profileSchema, token),
    getFromApi("/restaurants?limit=20", searchResultSchema, token),
  ]);

  const hour = Number(
    new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(now),
  );
  const localTime = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(now);
  return {
    profile,
    mealTime: mealTimeAt(hour),
    localTime,
    weather: await currentWeather(profile.city),
    nearby: summariseNearby(nearby),
  };
}

// The cuisines open in the user's city and the best-rated dish of a few restaurants, all already filtered to what the
// user can eat. Genie suggests from these, or from a search, instead of from general knowledge.
function summariseNearby({ restaurants }: SearchResult): GenieContext["nearby"] {
  const cuisines = [...new Set(restaurants.map((restaurant) => restaurant.cuisine))].sort();
  const highlights = restaurants
    .flatMap((restaurant) => {
      const [best] = restaurant.dishes.toSorted((a, b) => b.rating - a.rating);
      return best ? [{ dish: best, restaurant }] : [];
    })
    .toSorted((a, b) => b.dish.rating - a.dish.rating)
    .slice(0, HIGHLIGHTS)
    .map(({ dish, restaurant }) => `${dish.name} (${restaurant.cuisine}) at ${restaurant.name}, ₹${dish.price}`);
  return { cuisines, highlights };
}

function mealTimeAt(hour: number): string {
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "evening snacks";
  if (hour >= 19 && hour < 23) return "dinner";
  return "late night";
}

// Weather only flavours suggestions, so a slow or failed lookup leaves it out rather than failing the turn.
async function currentWeather(city: City): Promise<string | null> {
  const { latitude, longitude } = CITY_COORDINATES[city];
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500), next: { revalidate: 900 } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { current } = weatherSchema.parse(await res.json());
    const words = WEATHER_WORDS.find(([maxCode]) => current.weather_code <= maxCode)?.[1] ?? "unsettled";
    return `${Math.round(current.temperature_2m)}°C, ${words}`;
  } catch (error) {
    console.warn(`Weather for ${city} is unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
