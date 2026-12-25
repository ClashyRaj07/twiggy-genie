type Point = { lat: number; lng: number };

const EARTH_RADIUS_KM = 6371;
// Straight-line distance at an average city speed of 20 km/h, which is three minutes per kilometre.
const MINUTES_PER_KM = 3;

export function distanceKm(from: Point, to: Point): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function travelMinutes(km: number): number {
  return Math.ceil(km * MINUTES_PER_KM);
}
