import {
    isValidCoordinate,
    isValidAccuracy,
    LOCATION_SOURCE,
    GPS_ACCURACY_WARNING_THRESHOLD_M,
} from './evidenceTypes.js';

/**
 * Captura fix de GPS individual por fotografia (CA-02, CA-04).
 * - Nunca bloqueia a captura se o GPS falhar ou estiver indisponível.
 * - Nunca copia silenciosamente as coordenadas gerais da vistoria como posição da foto.
 * - Registra timestamp do fix, precisão horizontal e aviso quando > 30m.
 */
export async function capturePhotoGpsFix(options = {}) {
    const {
        timeoutMs = 10000,
        maximumAgeMs = 15000,
        accuracyWarningThresholdM = GPS_ACCURACY_WARNING_THRESHOLD_M,
        geolocationProvider = typeof navigator !== 'undefined' ? navigator.geolocation : null,
    } = options;

    if (!geolocationProvider || typeof geolocationProvider.getCurrentPosition !== 'function') {
        return {
            latitude: null,
            longitude: null,
            horizontal_accuracy_m: null,
            altitude_m: null,
            gps_fix_at: null,
            location_source: LOCATION_SOURCE.UNKNOWN,
            accuracy_warning: false,
            warning_message: 'Geolocalização indisponível neste dispositivo.',
        };
    }

    try {
        const position = await new Promise((resolve, reject) => {
            geolocationProvider.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: true,
                timeout: timeoutMs,
                maximumAge: maximumAgeMs,
            });
        });

        const coords = position?.coords || {};
        if (!isValidCoordinate(coords.latitude, coords.longitude)) {
            return {
                latitude: null,
                longitude: null,
                horizontal_accuracy_m: null,
                altitude_m: null,
                gps_fix_at: null,
                location_source: LOCATION_SOURCE.UNKNOWN,
                accuracy_warning: false,
                warning_message: 'Coordenadas inválidas retornadas pelo GPS.',
            };
        }

        const accuracy = isValidAccuracy(coords.accuracy) ? Number(coords.accuracy.toFixed(1)) : null;
        const fixAt = position.timestamp ? new Date(position.timestamp).toISOString() : new Date().toISOString();
        const accuracyWarning = accuracy !== null && accuracy > accuracyWarningThresholdM;

        return {
            latitude: Number(Number(coords.latitude).toFixed(6)),
            longitude: Number(Number(coords.longitude).toFixed(6)),
            horizontal_accuracy_m: accuracy,
            altitude_m: typeof coords.altitude === 'number' && Number.isFinite(coords.altitude)
                ? Number(coords.altitude.toFixed(2))
                : null,
            gps_fix_at: fixAt,
            location_source: LOCATION_SOURCE.DEVICE,
            accuracy_warning: accuracyWarning,
            warning_message: accuracyWarning
                ? `Precisão horizontal baixa (± ${accuracy} m > ${accuracyWarningThresholdM} m).`
                : null,
        };
    } catch (err) {
        return {
            latitude: null,
            longitude: null,
            horizontal_accuracy_m: null,
            altitude_m: null,
            gps_fix_at: null,
            location_source: LOCATION_SOURCE.UNKNOWN,
            accuracy_warning: false,
            warning_message: err?.message || 'Não foi possível obter fix de GPS no momento da captura.',
        };
    }
}
