import exifr from 'exifr';
import {
    isValidCoordinate,
    isValidAzimuth,
    TIME_SOURCE,
    LOCATION_SOURCE,
    CLOCK_DIVERGENCE_THRESHOLD_MS,
} from './evidenceTypes.js';

/**
 * Extrai metadados EXIF de forma segura (CA-05, CA-06).
 * - Respeita ausências: nunca inventa coordenadas, fuso ou hora de upload como captura.
 * - Se EXIF não informar offset/fuso (OffsetTimeOriginal), não converte para UTC por suposição.
 */
export async function extractSafeExif(fileOrBuffer) {
    const empty = {
        latitude: null,
        longitude: null,
        altitude_m: null,
        azimuth_deg: null,
        azimuth_ref: null,
        crs: 'EPSG:4326',
        location_source: LOCATION_SOURCE.UNKNOWN,
        captured_local: null,
        capture_tz: null,
        captured_at_utc: null,
        time_source: TIME_SOURCE.UNKNOWN,
        orientation: 1,
        gps_datum: null,
        exif_present: false,
    };

    if (!fileOrBuffer) return empty;

    try {
        const [gpsMeta, exif] = await Promise.all([
            exifr.gps(fileOrBuffer).catch(() => null),
            exifr.parse(fileOrBuffer, {
                tiff: true,
                exif: true,
                gps: true,
                ifd0: true,
            }).catch(() => null),
        ]);

        if (!gpsMeta && !exif) return empty;

        const result = { ...empty, exif_present: true };

        // 1. Coordenadas GPS
        const rawLat = gpsMeta?.latitude ?? exif?.latitude;
        const rawLng = gpsMeta?.longitude ?? exif?.longitude;
        if (isValidCoordinate(rawLat, rawLng)) {
            result.latitude = Number(Number(rawLat).toFixed(6));
            result.longitude = Number(Number(rawLng).toFixed(6));
            result.location_source = LOCATION_SOURCE.EXIF;
        }

        if (typeof exif?.GPSAltitude === 'number' && Number.isFinite(exif.GPSAltitude)) {
            result.altitude_m = Number(exif.GPSAltitude.toFixed(2));
        }

        if (typeof exif?.GPSImgDirection === 'number' && isValidAzimuth(exif.GPSImgDirection)) {
            result.azimuth_deg = Number(exif.GPSImgDirection.toFixed(2));
            if (exif.GPSImgDirectionRef === 'T') result.azimuth_ref = 'true_north';
            else if (exif.GPSImgDirectionRef === 'M') result.azimuth_ref = 'magnetic_north';
        }

        if (exif?.GPSMapDatum) {
            result.gps_datum = String(exif.GPSMapDatum).trim();
        }

        // 2. Orientação EXIF
        if (typeof exif?.Orientation === 'number') {
            result.orientation = exif.Orientation;
        }

        // 3. Data e Hora Original + Fuso (OffsetTimeOriginal)
        const rawDate = exif?.DateTimeOriginal || exif?.CreateDate || null;
        const rawOffset = exif?.OffsetTimeOriginal || exif?.OffsetTimeDigitized || exif?.OffsetTime || null;

        if (rawDate) {
            result.time_source = TIME_SOURCE.EXIF;
            if (rawOffset && typeof rawOffset === 'string' && /^[+-]\d{2}:\d{2}$/.test(rawOffset.trim())) {
                result.capture_tz = rawOffset.trim();
            }

            if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
                const pad = (n) => String(n).padStart(2, '0');
                const localIso = `${rawDate.getFullYear()}-${pad(rawDate.getMonth() + 1)}-${pad(rawDate.getDate())}T${pad(rawDate.getHours())}:${pad(rawDate.getMinutes())}:${pad(rawDate.getSeconds())}`;
                result.captured_local = localIso;

                // Só converte para UTC quando o fuso/offset é explicitamente conhecido no EXIF
                if (result.capture_tz) {
                    const parsedWithTz = new Date(`${localIso}${result.capture_tz}`);
                    if (!isNaN(parsedWithTz.getTime())) {
                        result.captured_at_utc = parsedWithTz.toISOString();
                    }
                }
            } else if (typeof rawDate === 'string') {
                const normalized = rawDate.trim().replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3').replace(' ', 'T');
                result.captured_local = normalized;
                if (result.capture_tz) {
                    const parsedWithTz = new Date(`${normalized}${result.capture_tz}`);
                    if (!isNaN(parsedWithTz.getTime())) {
                        result.captured_at_utc = parsedWithTz.toISOString();
                    }
                }
            }
        }

        return result;
    } catch (err) {
        console.warn('[exifExtractor] Falha ao ler EXIF:', err?.message || err);
        return empty;
    }
}

/**
 * Detecta divergência de relógio entre captura informada e instante do servidor/dispositivo.
 */
export function detectClockDivergence(capturedUtc, referenceUtc = new Date()) {
    if (!capturedUtc) return false;
    const capMs = new Date(capturedUtc).getTime();
    const refMs = new Date(referenceUtc).getTime();
    if (!Number.isFinite(capMs) || !Number.isFinite(refMs)) return false;
    // Se captura está no futuro além da tolerância, sinaliza divergência
    return capMs - refMs > CLOCK_DIVERGENCE_THRESHOLD_MS;
}

/**
 * Formata timestamp local/UTC para exibição humana no padrão dd/mm/aaaa HH:mm:ss (fuso).
 */
export function formatCaptureDateTime(evidence) {
    if (!evidence) return 'Não disponível';

    if (evidence.captured_at_utc) {
        try {
            const d = new Date(evidence.captured_at_utc);
            if (!isNaN(d.getTime())) {
                const formatted = d.toLocaleString('pt-BR', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                });
                const tz = evidence.capture_tz ? ` (UTC${evidence.capture_tz})` : '';
                return `${formatted}${tz}`;
            }
        } catch {
            // fallback
        }
    }

    if (evidence.captured_local) {
        const m = String(evidence.captured_local).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
        if (m) {
            const tz = evidence.capture_tz ? ` (UTC${evidence.capture_tz})` : ' (sem fuso informado)';
            return `${m[3]}/${m[2]}/${m[1]}, ${m[4]}:${m[5]}:${m[6]}${tz}`;
        }
        return String(evidence.captured_local);
    }

    return 'Não disponível';
}
