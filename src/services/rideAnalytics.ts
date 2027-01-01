import type { RideSplit, RideTrackPoint } from '../types';
import { haversineKm } from './gpx';

/**
 * Applies median smoothing to altitude samples to suppress GPS vertical noise.
 */
export function medianSmoothElevation(
  points: RideTrackPoint[],
  windowSize = 5
): RideTrackPoint[] {
  if (points.length < 3) return points;
  const half = Math.floor(windowSize / 2);
  return points.map((pt, i) => {
    if (pt.ele === undefined || !Number.isFinite(pt.ele)) return pt;
    const vals: number[] = [];
    const start = Math.max(0, i - half);
    const end = Math.min(points.length - 1, i + half);
    for (let j = start; j <= end; j++) {
      const e = points[j].ele;
      if (e !== undefined && Number.isFinite(e)) vals.push(e);
    }
    if (vals.length < 3) return pt;
    vals.sort((a, b) => a - b);
    const mid = Math.floor(vals.length / 2);
    const median =
      vals.length % 2 === 1 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
    return { ...pt, ele: Number(median.toFixed(1)) };
  });
}

/**
 * Calculates total elevation gain/loss using hysteresis threshold to avoid micro-jitter.
 */
export function computeElevationTotals(
  points: RideTrackPoint[],
  thresholdM = 2.0
): { gainM: number; lossM: number; minM: number | null; maxM: number | null } {
  const smoothed = medianSmoothElevation(points, 5);
  let gainM = 0;
  let lossM = 0;
  let minM: number | null = null;
  let maxM: number | null = null;
  let anchorEle: number | null = null;

  for (const pt of smoothed) {
    if (pt.ele === undefined || !Number.isFinite(pt.ele)) continue;
    minM = minM === null ? pt.ele : Math.min(minM, pt.ele);
    maxM = maxM === null ? pt.ele : Math.max(maxM, pt.ele);
    if (anchorEle === null) {
      anchorEle = pt.ele;
      continue;
    }
    const delta = pt.ele - anchorEle;
    if (Math.abs(delta) >= thresholdM) {
      if (delta > 0) gainM += delta;
      else lossM += Math.abs(delta);
      anchorEle = pt.ele;
    }
  }

  return {
    gainM: Math.round(gainM),
    lossM: Math.round(lossM),
    minM: minM !== null ? Math.round(minM) : null,
    maxM: maxM !== null ? Math.round(maxM) : null,
  };
}

/**
 * Computes cumulative distKm for track points if missing.
 */
export function ensureCumulativeDistance(points: RideTrackPoint[]): RideTrackPoint[] {
  let dist = 0;
  return points.map((pt, i) => {
    if (i > 0) {
      dist += haversineKm(points[i - 1].lat, points[i - 1].lon, pt.lat, pt.lon);
    }
    return {
      ...pt,
      distKm: pt.distKm !== undefined && Number.isFinite(pt.distKm) ? pt.distKm : dist,
    };
  });
}

/**
 * Builds 1 km splits from track points (km index, durationSec, avgSpeedKmh, elevation delta).
 */
export function computeSplits(rawPoints: RideTrackPoint[]): RideSplit[] {
  if (rawPoints.length < 2) return [];
  const points = ensureCumulativeDistance(medianSmoothElevation(rawPoints, 5));
  const splits: RideSplit[] = [];

  let splitStartIdx = 0;
  let nextKmMark = 1;

  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    const dKm = pt.distKm ?? 0;

    while (dKm >= nextKmMark) {
      const startPt = points[splitStartIdx];
      const segDist = Math.max(0.05, dKm - (startPt.distKm ?? 0));
      const dtSec =
        pt.time !== undefined && startPt.time !== undefined && pt.time > startPt.time
          ? (pt.time - startPt.time) / 1000
          : 0;
      const avgSpeedKmh = dtSec > 0 ? segDist / (dtSec / 3600) : 0;
      const eleDeltaM =
        pt.ele !== undefined && startPt.ele !== undefined
          ? Math.round(pt.ele - startPt.ele)
          : 0;

      splits.push({
        km: nextKmMark,
        durationSec: Math.round(dtSec),
        avgSpeedKmh: Number(Math.min(100, avgSpeedKmh).toFixed(1)),
        eleDeltaM,
        distanceKm: Number(segDist.toFixed(2)),
      });

      splitStartIdx = i;
      nextKmMark += 1;
    }
  }

  // Add final partial split if >= 0.2 km
  const lastPt = points[points.length - 1];
  const lastStart = points[splitStartIdx];
  const remKm = (lastPt.distKm ?? 0) - (lastStart.distKm ?? 0);
  if (remKm >= 0.2 && lastPt !== lastStart) {
    const dtSec =
      lastPt.time !== undefined && lastStart.time !== undefined && lastPt.time > lastStart.time
        ? (lastPt.time - lastStart.time) / 1000
        : 0;
    const avgSpeedKmh = dtSec > 0 ? remKm / (dtSec / 3600) : 0;
    const eleDeltaM =
      lastPt.ele !== undefined && lastStart.ele !== undefined
        ? Math.round(lastPt.ele - lastStart.ele)
        : 0;
    splits.push({
      km: nextKmMark,
      durationSec: Math.round(dtSec),
      avgSpeedKmh: Number(Math.min(100, avgSpeedKmh).toFixed(1)),
      eleDeltaM,
      distanceKm: Number(remKm.toFixed(2)),
    });
  }

  return splits;
}

/**
 * Trims first and last N meters from a track for Privacy Zone protection.
 */
export function trimTrackForPrivacy<T extends { lat: number; lon: number }>(
  points: T[],
  trimMeters: number
): T[] {
  if (!trimMeters || trimMeters <= 0 || points.length < 3) return points;
  const trimKm = trimMeters / 1000;

  let totalKm = 0;
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    totalKm += haversineKm(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon
    );
    cum.push(totalKm);
  }

  // If the ride is shorter than 2 * trim + 100 m, avoid returning an empty track
  if (totalKm <= trimKm * 2 + 0.1) {
    return points.slice(Math.floor(points.length * 0.25), Math.ceil(points.length * 0.75));
  }

  const endLimitKm = totalKm - trimKm;
  return points.filter((_, idx) => cum[idx] >= trimKm && cum[idx] <= endLimitKm);
}

/**
 * Minimum distance (in meters) from a GPS coordinate to a polyline route.
 */
export function distanceToPolylineM(
  lat: number,
  lon: number,
  polyline: { lat: number; lon: number }[]
): number {
  if (polyline.length === 0) return Infinity;
  if (polyline.length === 1) {
    return haversineKm(lat, lon, polyline[0].lat, polyline[0].lon) * 1000;
  }

  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const cosLat = Math.cos(toRad(lat));
  const px = toRad(lon) * cosLat * R;
  const py = toRad(lat) * R;

  let minSq = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const ax = toRad(a.lon) * cosLat * R;
    const ay = toRad(a.lat) * R;
    const bx = toRad(b.lon) * cosLat * R;
    const by = toRad(b.lat) * R;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    }
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    const dSq = (px - cx) ** 2 + (py - cy) ** 2;
    if (dSq < minSq) minSq = dSq;
  }

  return Math.sqrt(minSq);
}

/**
 * Downsamples a track array evenly while keeping start and end points intact.
 */
export function downsampleTrack<T>(points: T[], maxPoints = 600): T[] {
  if (points.length <= maxPoints) return points;
  const out: T[] = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    out.push(points[Math.round(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Builds an SVG line + area path for elevation or speed profile charts.
 */
export function buildSeriesSvgPath(
  values: number[],
  width = 300,
  height = 72,
  pad = 6
): { line: string; area: string; min: number; max: number } | null {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return null;

  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = Math.max(1, max - min);

  const step = Math.max(1, Math.floor(finite.length / 120));
  const coords: [number, number][] = [];
  for (let i = 0; i < finite.length; i += step) {
    const x = pad + (i / Math.max(1, finite.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (finite[i] - min) / span) * (height - pad * 2);
    coords.push([x, y]);
  }
  const lastVal = finite[finite.length - 1];
  const lastX = width - pad;
  const lastY = pad + (1 - (lastVal - min) / span) * (height - pad * 2);
  if (coords.length === 0 || coords[coords.length - 1][0] < lastX - 1) {
    coords.push([lastX, lastY]);
  }

  const line = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const area = `${line} L${coords[coords.length - 1][0].toFixed(1)},${height} L${coords[0][0].toFixed(1)},${height} Z`;
  return { line, area, min, max };
}
