import { apiClient, getNetworkConfig } from '../network';

export interface TrackPoint {
  lat: number;
  lon: number;
  ele?: number;
  time?: number; // epoch ms
  distKm: number; // cumulative
  speedKmh?: number;
  gradePct?: number;
  synthetic?: boolean; // true for road-snapped bridge points
}

export type CleanSensitivity = 'gentle' | 'balanced' | 'strict';

export const SENSITIVITY_CONFIG: Record<
  CleanSensitivity,
  {
    label: string;
    maxSpeedKmh: number;
    minJumpKm: number;
    maxStepNoTimeKm: number;
    maxDirectChordKm: number;
  }
> = {
  gentle: {
    label: 'Щадящий',
    maxSpeedKmh: 78,
    minJumpKm: 0.35,
    maxStepNoTimeKm: 2.0,
    maxDirectChordKm: 1.2,
  },
  balanced: {
    label: 'Баланс',
    maxSpeedKmh: 65,
    minJumpKm: 0.22,
    maxStepNoTimeKm: 1.2,
    maxDirectChordKm: 0.65,
  },
  strict: {
    label: 'Строгий',
    maxSpeedKmh: 52,
    minJumpKm: 0.14,
    maxStepNoTimeKm: 0.7,
    maxDirectChordKm: 0.35,
  },
};

export interface SpoofCluster {
  startIndex: number;
  endIndex: number;
  removedCount: number;
  maxJumpKm: number;
  removedKm: number;
  durationSec: number;
  anchor: TrackPoint;
  resume: TrackPoint | null;
}

export interface BridgeSegment {
  points: { lat: number; lon: number }[];
  viaRoad: boolean;
  distanceKm: number;
}

export interface ParsedWorkout {
  name: string;
  source: 'gpx' | 'csv';
  date: string;
  distanceKm: number;
  durationSec: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  paceMinPerKm: number | null;
  elevationGainM: number;
  elevationLossM: number;
  minEleM: number | null;
  maxEleM: number | null;
  maxGradePct: number;
  points: TrackPoint[];
}

export interface CleanedWorkoutResult {
  raw: ParsedWorkout;
  cleaned: ParsedWorkout;
  sensitivity: CleanSensitivity;
  removedPoints: number;
  removedDistanceKm: number;
  clusters: SpoofCluster[];
  removedSegments: { from: TrackPoint; to: TrackPoint }[];
  bridges: BridgeSegment[];
  roadsSnapped: boolean;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function formatPace(speedKmh: number): string {
  if (!Number.isFinite(speedKmh) || speedKmh < 0.8) return '—';
  const minPerKm = 60 / speedKmh;
  const mins = Math.floor(minPerKm);
  const secs = Math.round((minPerKm - mins) * 60);
  if (secs === 60) return `${mins + 1}:00`;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function computeWorkoutMetrics(
  rawPoints: { lat: number; lon: number; ele?: number; time?: number; synthetic?: boolean }[],
  name: string
): ParsedWorkout {
  const points: TrackPoint[] = [];
  let totalDistKm = 0;
  let elevationGainM = 0;
  let elevationLossM = 0;
  let minEle: number | null = null;
  let maxEle: number | null = null;
  let maxSpeedKmh = 0;
  let maxGradePct = 0;
  let lastSmoothedEle: number | null = null;

  for (let i = 0; i < rawPoints.length; i++) {
    const pt = rawPoints[i];
    const { lat, lon, ele, time, synthetic } = pt;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    if (ele !== undefined && Number.isFinite(ele)) {
      minEle = minEle === null ? ele : Math.min(minEle, ele);
      maxEle = maxEle === null ? ele : Math.max(maxEle, ele);
    }

    let speedKmh: number | undefined;
    let gradePct: number | undefined;

    if (points.length > 0) {
      const prev = points[points.length - 1];
      const segKm = haversineKm(prev.lat, prev.lon, lat, lon);
      totalDistKm += segKm;

      if (time && prev.time && time > prev.time) {
        const dtHours = (time - prev.time) / 3600000;
        const spd = segKm / dtHours;
        if (spd > 0 && spd < 250) {
          speedKmh = spd;
          if (!synthetic && spd < 120 && spd > maxSpeedKmh) maxSpeedKmh = spd;
        }
      }

      if (ele !== undefined && Number.isFinite(ele)) {
        if (lastSmoothedEle === null) {
          lastSmoothedEle = ele;
        } else {
          const dEle = ele - lastSmoothedEle;
          if (Math.abs(dEle) >= 2.2) {
            if (dEle > 0) elevationGainM += dEle;
            else elevationLossM += Math.abs(dEle);
            lastSmoothedEle = ele;
          }
        }
        if (prev.ele !== undefined && segKm > 0.015) {
          const g = ((ele - prev.ele) / (segKm * 1000)) * 100;
          if (Math.abs(g) <= 35) {
            gradePct = g;
            if (g > maxGradePct) maxGradePct = g;
          }
        }
      }
    } else if (ele !== undefined && Number.isFinite(ele)) {
      lastSmoothedEle = ele;
    }

    points.push({
      lat,
      lon,
      ele: ele !== undefined && Number.isFinite(ele) ? ele : undefined,
      time: time && Number.isFinite(time) ? time : undefined,
      distKm: totalDistKm,
      speedKmh,
      gradePct,
      synthetic,
    });
  }

  const firstTime = points.find((p) => p.time)?.time;
  const lastTime = [...points].reverse().find((p) => p.time)?.time;
  const durationSec =
    firstTime && lastTime && lastTime > firstTime ? (lastTime - firstTime) / 1000 : 0;
  const avgSpeedKmh = durationSec > 0 ? totalDistKm / (durationSec / 3600) : 0;

  return {
    name,
    source: 'gpx',
    date: firstTime ? new Date(firstTime).toISOString() : new Date().toISOString(),
    distanceKm: Number(totalDistKm.toFixed(2)),
    durationSec,
    avgSpeedKmh: Number(avgSpeedKmh.toFixed(1)),
    maxSpeedKmh: Number(maxSpeedKmh.toFixed(1)),
    paceMinPerKm: avgSpeedKmh > 0.8 ? 60 / avgSpeedKmh : null,
    elevationGainM: Math.round(elevationGainM),
    elevationLossM: Math.round(elevationLossM),
    minEleM: minEle !== null ? Math.round(minEle) : null,
    maxEleM: maxEle !== null ? Math.round(maxEle) : null,
    maxGradePct: Number(maxGradePct.toFixed(1)),
    points,
  };
}

export function parseGpx(xmlText: string, fileName = 'Тренировка.gpx'): ParsedWorkout {
  // Strip UTF-8 BOM and leading whitespace (common in Samsung Health / Windows exports)
  const cleanedXml = xmlText.replace(/^\uFEFF/, '').trim();
  const parser = new DOMParser();
  let doc = parser.parseFromString(cleanedXml, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    // Fallback to text/html parser for slightly non-strict XML / namespace quirks
    doc = parser.parseFromString(cleanedXml, 'text/html');
  }

  const nameNode =
    doc.querySelector('trk > name') ||
    doc.querySelector('metadata > name') ||
    doc.getElementsByTagNameNS('*', 'name')[0];
  const name = nameNode?.textContent?.trim() || fileName.replace(/\.gpx$/i, '');

  let rawNodes: Element[] = Array.from(doc.querySelectorAll('trkpt'));
  if (!rawNodes.length) {
    rawNodes = Array.from(doc.getElementsByTagNameNS('*', 'trkpt'));
  }
  if (!rawNodes.length) {
    rawNodes = Array.from(doc.querySelectorAll('rtept'));
  }
  if (!rawNodes.length) {
    rawNodes = Array.from(doc.getElementsByTagNameNS('*', 'rtept'));
  }
  if (!rawNodes.length) {
    rawNodes = Array.from(doc.querySelectorAll('wpt'));
  }

  if (rawNodes.length < 2) {
    throw new Error('В GPX-файле не найдены точки маршрута (trkpt/rtept).');
  }

  const rawPts = rawNodes
    .map((el) => {
      const lat = parseFloat(el.getAttribute('lat') || '');
      const lon = parseFloat(el.getAttribute('lon') || '');
      const eleNode = el.querySelector('ele') || el.getElementsByTagNameNS('*', 'ele')[0];
      const eleText = eleNode?.textContent;
      const ele = eleText !== undefined && eleText !== null ? parseFloat(eleText) : undefined;
      const timeNode = el.querySelector('time') || el.getElementsByTagNameNS('*', 'time')[0];
      const timeText = timeNode?.textContent;
      const time = timeText ? Date.parse(timeText) : undefined;
      return { lat, lon, ele, time };
    })
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));

  if (rawPts.length < 2) {
    throw new Error('В GPX-файле недостаточно валидных координат.');
  }

  return computeWorkoutMetrics(rawPts, name);
}

/**
 * Surgical GPS Spoofing Cleaner:
 * Only excises confirmed physically impossible jumps / airport spoofing clusters,
 * leaving every legitimate real GPS point untouched.
 */
export function cleanSpoofedTrack(
  raw: ParsedWorkout,
  sensitivity: CleanSensitivity = 'balanced'
): CleanedWorkoutResult {
  const { maxSpeedKmh, minJumpKm, maxStepNoTimeKm, maxDirectChordKm } =
    SENSITIVITY_CONFIG[sensitivity];

  const pts = raw.points;
  if (pts.length < 4) {
    return {
      raw,
      cleaned: raw,
      sensitivity,
      removedPoints: 0,
      removedDistanceKm: 0,
      clusters: [],
      removedSegments: [],
      bridges: [],
      roadsSnapped: false,
    };
  }

  const kept: TrackPoint[] = [pts[0]];
  const removedSegments: { from: TrackPoint; to: TrackPoint }[] = [];
  const clusters: SpoofCluster[] = [];

  let i = 1;
  while (i < pts.length) {
    const anchor = kept[kept.length - 1];
    const curr = pts[i];
    const segKm = haversineKm(anchor.lat, anchor.lon, curr.lat, curr.lon);
    const dtHours =
      curr.time && anchor.time && curr.time > anchor.time
        ? (curr.time - anchor.time) / 3600000
        : null;
    const speedKmh = dtHours && dtHours > 0 ? segKm / dtHours : null;

    // Rule A: physically impossible teleport spike / spoofing excursion
    const isTeleport =
      (speedKmh !== null && speedKmh > maxSpeedKmh && segKm >= minJumpKm) ||
      (speedKmh === null && segKm > maxStepNoTimeKm);

    // Rule B: long straight GPS-dropout chord cutting across buildings (slow avg speed due to long gap)
    const isSparseChord = !isTeleport && segKm >= maxDirectChordKm;

    if (isSparseChord) {
      clusters.push({
        startIndex: i,
        endIndex: i,
        removedCount: 0,
        maxJumpKm: Number(segKm.toFixed(2)),
        removedKm: 0,
        durationSec: dtHours ? Math.round(dtHours * 3600) : 0,
        anchor,
        resume: curr,
      });
      removedSegments.push({ from: anchor, to: curr });
      kept.push(curr);
      i++;
      continue;
    }

    if (!isTeleport) {
      kept.push(curr);
      i++;
      continue;
    }

    let clusterEnd = i;
    let maxJumpKm = segKm;
    let removedKm = segKm;
    let j = i + 1;
    let reconnected = false;
    let resumePt: TrackPoint | null = null;

    // Track the centroid of the spoofed excursion (e.g., Sheremetyevo airport cluster)
    let sumSpoofLat = curr.lat;
    let sumSpoofLon = curr.lon;
    let spoofCount = 1;

    while (j < pts.length) {
      const cand = pts[j];
      const prevBad = pts[j - 1];
      const stepKm = haversineKm(prevBad.lat, prevBad.lon, cand.lat, cand.lon);
      const distFromAnchor = haversineKm(anchor.lat, anchor.lon, cand.lat, cand.lon);
      const spoofLat = sumSpoofLat / spoofCount;
      const spoofLon = sumSpoofLon / spoofCount;
      const distFromSpoofCenter = haversineKm(spoofLat, spoofLon, cand.lat, cand.lon);

      const dtFromAnchorH =
        cand.time && anchor.time && cand.time > anchor.time
          ? (cand.time - anchor.time) / 3600000
          : null;

      // Cap reachable radius so long airport spoofing (20+ min) never grows large enough to swallow Sheremetyevo
      const reachableKm =
        dtFromAnchorH !== null
          ? Math.min(8.5, Math.max(0.9, dtFromAnchorH * 28 + 0.5))
          : 3.5;

      // Crucial invariant: never reconnect to a point that is still inside the spoofed cluster!
      const farFromSpoofCenter =
        maxJumpKm < 3.5 || distFromSpoofCenter > Math.max(2.0, maxJumpKm * 0.45);

      const nextOk =
        j + 1 >= pts.length ||
        (() => {
          const nxt = pts[j + 1];
          const nKm = haversineKm(cand.lat, cand.lon, nxt.lat, nxt.lon);
          const nH =
            nxt.time && cand.time && nxt.time > cand.time
              ? (nxt.time - cand.time) / 3600000
              : null;
          return nH === null ? nKm < maxStepNoTimeKm : nKm / nH <= maxSpeedKmh;
        })();

      // Only accept reconnection when point is BOTH near the real route AND escaped the spoofed cluster
      if (distFromAnchor <= reachableKm && farFromSpoofCenter && nextOk) {
        clusterEnd = j - 1;
        reconnected = true;
        resumePt = cand;
        break;
      }

      removedKm += stepKm;
      if (distFromAnchor > maxJumpKm) maxJumpKm = distFromAnchor;
      sumSpoofLat += cand.lat;
      sumSpoofLon += cand.lon;
      spoofCount++;
      j++;
    }

    if (!reconnected) {
      clusterEnd = pts.length - 1;
    }

    const durationSec =
      pts[clusterEnd].time && pts[i].time && pts[clusterEnd].time! >= pts[i].time!
        ? Math.round((pts[clusterEnd].time! - pts[i].time!) / 1000)
        : 0;

    clusters.push({
      startIndex: i,
      endIndex: clusterEnd,
      removedCount: clusterEnd - i + 1,
      maxJumpKm: Number(maxJumpKm.toFixed(2)),
      removedKm: Number(removedKm.toFixed(2)),
      durationSec,
      anchor,
      resume: resumePt,
    });

    removedSegments.push({ from: anchor, to: pts[i] });
    for (let k = i; k < clusterEnd; k++) {
      removedSegments.push({ from: pts[k], to: pts[k + 1] });
    }
    if (reconnected && clusterEnd + 1 < pts.length) {
      removedSegments.push({ from: pts[clusterEnd], to: pts[clusterEnd + 1] });
    }

    i = clusterEnd + 1;
  }

  const cleaned = computeWorkoutMetrics(kept, raw.name);
  const removedPoints = raw.points.length - cleaned.points.length;
  const removedDistanceKm = Math.max(0, Number((raw.distanceKm - cleaned.distanceKm).toFixed(2)));

  return {
    raw,
    cleaned,
    sensitivity,
    removedPoints,
    removedDistanceKm,
    clusters,
    removedSegments,
    bridges: [],
    roadsSnapped: false,
  };
}

/**
 * Fetches real street/bike-path routing via free public OSRM API
 * to neatly bridge ONLY the excised spoofing gaps without cutting through buildings.
 */
export async function snapSpoofGapsToRoads(
  result: CleanedWorkoutResult
): Promise<CleanedWorkoutResult> {
  if (!result.clusters.length) return result;

  const bridges: BridgeSegment[] = [];
  const mergedPoints: { lat: number; lon: number; ele?: number; time?: number; synthetic?: boolean }[] = [];

  // Reconstruct clean track inserting road-snapped bridge points only between anchor -> resume
  const clusterByAnchor = new Map<string, SpoofCluster>();
  for (const c of result.clusters) {
    if (c.resume) {
      clusterByAnchor.set(`${c.anchor.lat.toFixed(6)},${c.anchor.lon.toFixed(6)}`, c);
    }
  }

  const cleanPts = result.cleaned.points;
  for (let i = 0; i < cleanPts.length; i++) {
    const curr = cleanPts[i];
    mergedPoints.push(curr);

    const key = `${curr.lat.toFixed(6)},${curr.lon.toFixed(6)}`;
    const cluster = clusterByAnchor.get(key);
    if (cluster && cluster.resume && i + 1 < cleanPts.length) {
      const start = cluster.anchor;
      const end = cluster.resume;
      try {
        const { ROUTING_URL } = getNetworkConfig();
        const url = `${ROUTING_URL}/${start.lon},${start.lat};${end.lon},${end.lat}?overview=full&geometries=geojson`;
        const json = await apiClient.get<{
          routes?: Array<{ distance?: number; geometry?: { coordinates?: [number, number][] } }>;
        }>(url, { timeoutMs: 10_000, retries: 2, trackNetworkState: false });
        const coords: [number, number][] | undefined = json.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          const bridgePts = coords.map(([lon, lat]) => ({ lat, lon }));
          const bridgeDist = (json.routes?.[0]?.distance ?? 0) / 1000;
          bridges.push({ points: bridgePts, viaRoad: true, distanceKm: bridgeDist });

          // Interpolate elevation & timestamps smoothly across intermediate bridge points
          const inner = bridgePts.slice(1, -1);
          inner.forEach((bp, idx) => {
            const f = (idx + 1) / (inner.length + 1);
            const ele =
              start.ele !== undefined && end.ele !== undefined
                ? start.ele + (end.ele - start.ele) * f
                : start.ele ?? end.ele;
            const time =
              start.time && end.time ? Math.round(start.time + (end.time - start.time) * f) : undefined;
            mergedPoints.push({ lat: bp.lat, lon: bp.lon, ele, time, synthetic: true });
          });
          continue;
        }
      } catch {
        // Fallback: keep direct bridge, flag viaRoad=false
      }
      bridges.push({
        points: [
          { lat: start.lat, lon: start.lon },
          { lat: end.lat, lon: end.lon },
        ],
        viaRoad: false,
        distanceKm: haversineKm(start.lat, start.lon, end.lat, end.lon),
      });
    }
  }

  const repaired = computeWorkoutMetrics(mergedPoints, result.raw.name);
  const removedDistanceKm = Math.max(
    0,
    Number((result.raw.distanceKm - repaired.distanceKm).toFixed(2))
  );

  return {
    ...result,
    cleaned: repaired,
    removedDistanceKm,
    bridges,
    roadsSnapped: bridges.some((b) => b.viaRoad),
  };
}

export function exportCleanedGpx(workout: ParsedWorkout): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ptsXml = workout.points
    .map((p) => {
      const eleTag = p.ele !== undefined ? `<ele>${p.ele.toFixed(1)}</ele>` : '';
      const timeTag = p.time ? `<time>${new Date(p.time).toISOString()}</time>` : '';
      return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">${eleTag}${timeTag}</trkpt>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="VELOPRUSHKA GPS Cleaner">
  <trk>
    <name>${esc(workout.name)} (очищен)</name>
    <trkseg>
${ptsXml}
    </trkseg>
  </trk>
</gpx>`;
}

export function buildElevationSvgPath(
  points: TrackPoint[],
  width = 320,
  height = 80,
  pad = 8
): { line: string; area: string } | null {
  const elePts = points.filter((p) => p.ele !== undefined);
  if (elePts.length < 2) return null;

  const maxDist = Math.max(0.01, elePts[elePts.length - 1].distKm);
  let minE = Infinity,
    maxE = -Infinity;
  for (const p of elePts) {
    if (p.ele! < minE) minE = p.ele!;
    if (p.ele! > maxE) maxE = p.ele!;
  }
  const spanE = Math.max(5, maxE - minE);
  const step = Math.max(1, Math.floor(elePts.length / 180));

  const coords: [number, number][] = [];
  for (let i = 0; i < elePts.length; i += step) {
    const p = elePts[i];
    const x = pad + (p.distKm / maxDist) * (width - pad * 2);
    const y = pad + (1 - (p.ele! - minE) / spanE) * (height - pad * 2);
    coords.push([x, y]);
  }
  if (coords.length < 2) return null;

  const line = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const lastX = coords[coords.length - 1][0].toFixed(1);
  const firstX = coords[0][0].toFixed(1);
  const area = `${line} L${lastX},${height} L${firstX},${height} Z`;
  return { line, area };
}
