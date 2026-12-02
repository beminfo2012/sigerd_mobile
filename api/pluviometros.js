export default async function handler(request, response) {
    // Enable CORS
    response.setHeader('Access-Control-Allow-Credentials', true);
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
    response.setHeader(
        'Access-Control-Allow-Headers',
        'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
    );

    if (request.method === 'OPTIONS') {
        response.status(200).end();
        return;
    }

    const reqQuery = request.query || {};
    const targetIbge = String(reqQuery.ibge || '3204559').replace(/\D/g, '').trim() || '3204559';
    const targetUf = String(reqQuery.uf || 'ES').trim().toUpperCase();
    const targetMunicipio = String(reqQuery.municipio || (targetIbge === '3204559' ? 'Santa Maria de Jetibá' : '')).trim();
    const isSmj = targetIbge === '3204559';
    const fallbackLat = reqQuery.lat !== undefined && reqQuery.lat !== '' ? parseFloat(String(reqQuery.lat).replace(',', '.')) : null;
    const fallbackLng = reqQuery.lng !== undefined && reqQuery.lng !== '' ? parseFloat(String(reqQuery.lng).replace(',', '.')) : null;

    const normalizeText = (str) =>
        String(str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/^(municipio|prefeitura)\s+(municipal\s+)?de\s+/i, '')
            .trim();

    const parseCoord = (v) => {
        if (v === null || v === undefined || v === '' || v === '-') return null;
        const num = parseFloat(String(v).replace(',', '.'));
        return Number.isFinite(num) && Math.abs(num) > 0.001 ? num : null;
    };

    // Helper: format date as dd/mm/yyyy for ANA SOAP API
    const fmtBR = (d) => {
        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const yyyy = d.getFullYear();
        return `${dd}/${mm}/${yyyy}`;
    };

    // Helper: accumulate rain within a time window
    const calcAccumulation = (items, latestDate, hoursBack) => {
        const cutoff = new Date(latestDate.getTime() - hoursBack * 60 * 60 * 1000);
        return items.reduce((sum, item) => {
            const d = new Date(item.DataHora);
            if (isNaN(d.getTime())) return sum;
            if (d > cutoff && d <= latestDate) {
                return sum + (parseFloat(item.Chuva) || 0);
            }
            return sum;
        }, 0);
    };

    // --- FETCH CEMADEN ---
    const fetchCemadenSws = async () => {
        const swsToken = process.env.CEMADEN_SWS_TOKEN || '';
        if (!swsToken) return [];
        const swsUrl = `https://sws.cemaden.gov.br/PED/rest/pcds-acum/acumulados-recentes?codibge=${encodeURIComponent(targetIbge)}&token=${encodeURIComponent(swsToken)}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
            const res = await fetch(swsUrl, { signal: controller.signal });
            clearTimeout(timeout);
            if (!res.ok) return [];
            const rows = await res.json();
            if (!Array.isArray(rows)) return [];
            const parseNum = (v) => {
                if (v === '-' || v === null || v === undefined || v === '') return 0.0;
                const n = parseFloat(String(v).replace(',', '.'));
                return Number.isFinite(n) ? n : 0.0;
            };
            return rows.map((s) => ({
                id: String(s.codestacao || s.idestacao || '').trim(),
                name: s.nomeestacao || s.nome || 'Estação CEMADEN',
                cidade: s.municipio || s.cidade || targetMunicipio,
                codibge: String(s.codibge || targetIbge),
                lat: parseCoord(s.latitude ?? s.lat ?? s.vlr_lat),
                lon: parseCoord(s.longitude ?? s.lon ?? s.lng ?? s.vlr_lon),
                acc1hr: parseNum(s.acum1h ?? s.acc1hr ?? s.chuva1h),
                acc3hr: parseNum(s.acum3h ?? s.acc3hr ?? s.chuva3h),
                acc6hr: parseNum(s.acum6h ?? s.acc6hr ?? s.chuva6h),
                acc12hr: parseNum(s.acum12h ?? s.acc12hr ?? s.chuva12h),
                acc24hr: parseNum(s.acum24h ?? s.acc24hr ?? s.chuva24h),
                acc48hr: parseNum(s.acum48h ?? s.acc48hr ?? s.chuva48h),
                acc72hr: parseNum(s.acum72h ?? s.acc72hr ?? s.chuva72h),
                acc96hr: parseNum(s.acum96h ?? s.acc96hr ?? s.chuva96h),
                lastUpdate: s.datahora || s.datahoraUltimovalor || null,
                type: 'pluviometric'
            })).filter((s) => s.id);
        } catch (err) {
            clearTimeout(timeout);
            console.warn(`[CEMADEN-SWS] Failed: ${err.message}`);
            return [];
        }
    };

    const fetchCemadenMapaInterativoCoords = async () => {
        const endpoints = [
            'https://resources.cemaden.gov.br/dados/311_24.json',
            'https://resources.cemaden.gov.br/dados/327mi_24.json',
        ];
        const coordsMap = new Map();
        await Promise.allSettled(
            endpoints.map(async (ep) => {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 9000);
                try {
                    const res = await fetch(ep, { signal: controller.signal });
                    clearTimeout(timeout);
                    if (!res.ok) return;
                    let text = (await res.text()).trim();
                    // Strip JSONP wrapper: estacoes([...]);
                    text = text.replace(/^[a-zA-Z0-9_]+\(/, '').replace(/\);?$/, '');
                    const parsed = JSON.parse(text);
                    const list = Array.isArray(parsed) ? (parsed[0]?.estacao || []) : (parsed?.estacao || []);
                    for (const st of list) {
                        const lat = parseCoord(st.latitude);
                        const lng = parseCoord(st.longitude);
                        if (lat == null || lng == null) continue;
                        const entry = {
                            lat,
                            lng,
                            codestacao: st.codestacao || null,
                            cidade: st.cidade || null,
                            codibge: st.codibge ? String(st.codibge) : null,
                            acumulado: st.acumulado,
                        };
                        if (st.idestacao != null) coordsMap.set(String(st.idestacao).trim(), entry);
                        if (st.codestacao) coordsMap.set(String(st.codestacao).trim().toUpperCase(), entry);
                    }
                } catch (err) {
                    clearTimeout(timeout);
                    console.warn(`[CEMADEN-MAPA] Failed ${ep}: ${err.message}`);
                }
            })
        );
        return coordsMap;
    };

    const fetchCemaden = async () => {
        const url = `https://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=${encodeURIComponent(targetUf)}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000); // 10s timeout

        let stations = [];
        const [apiResSettled, mapaCoordsSettled] = await Promise.allSettled([
            (async () => {
                console.log(`[CEMADEN] Fetching UF=${targetUf} IBGE=${targetIbge}...`);
                const apiResponse = await fetch(url, { signal: controller.signal });
                clearTimeout(timeout);
                if (!apiResponse.ok) {
                    throw new Error(`CEMADEN connection failed: ${apiResponse.status}`);
                }
                return apiResponse.json();
            })(),
            fetchCemadenMapaInterativoCoords(),
        ]);

        const mapaCoords = mapaCoordsSettled.status === 'fulfilled' ? mapaCoordsSettled.value : new Map();

        try {
            if (apiResSettled.status !== 'fulfilled') {
                throw apiResSettled.reason || new Error('CEMADEN getJson2 failed');
            }
            const data = apiResSettled.value;
            const normTargetCity = normalizeText(targetMunicipio);
            const ibge6 = targetIbge.length >= 6 ? targetIbge.slice(0, 6) : targetIbge;

            // Filtra prioritariamente pelo código IBGE (codibge, codestacao ou idestacao) e fallback pelo nome normalizado
            const cityData = (Array.isArray(data) ? data : []).filter(s => {
                const stIbge = String(s.codibge || s.cod_ibge || '').replace(/\D/g, '').trim();
                const stCode = String(s.codestacao || '').trim();
                const stId = String(s.idestacao || '').trim();
                if (
                    targetIbge &&
                    (
                        stIbge === targetIbge ||
                        (stIbge.length === 6 && stIbge === ibge6) ||
                        stCode.startsWith(targetIbge) ||
                        stId.startsWith(targetIbge)
                    )
                ) {
                    return true;
                }
                if (normTargetCity && s.cidade) {
                    const normCidade = normalizeText(s.cidade);
                    return normCidade === normTargetCity ||
                        normCidade.includes(normTargetCity) ||
                        (normCidade.length >= 3 && normTargetCity.includes(normCidade));
                }
                return false;
            });

            const parseAcc = (v) => {
                if (v === '-' || v === null || v === undefined || v === '') return 0.0;
                const n = parseFloat(String(v).replace(',', '.'));
                return Number.isFinite(n) ? n : 0.0;
            };
            stations = cityData.map(s => {
                const idStr = String(s.codestacao || s.idestacao || '').trim();
                const mapInfo =
                    mapaCoords.get(String(s.idestacao ?? '').trim()) ||
                    mapaCoords.get(idStr.toUpperCase()) ||
                    null;
                const lat = parseCoord(s.latitude ?? s.lat ?? s.vlr_lat) ?? mapInfo?.lat ?? null;
                const lon = parseCoord(s.longitude ?? s.lon ?? s.lng ?? s.vlr_lon) ?? mapInfo?.lng ?? null;
                return {
                    id: idStr,
                    codestacao: mapInfo?.codestacao || s.codestacao || null,
                    name: s.nomeestacao || 'Estação CEMADEN',
                    cidade: s.cidade || mapInfo?.cidade || targetMunicipio,
                    codibge: String(s.codibge || targetIbge),
                    lat,
                    lon,
                    acc1hr: parseAcc(s.acc1hr),
                    acc3hr: parseAcc(s.acc3hr),
                    acc6hr: parseAcc(s.acc6hr),
                    acc12hr: parseAcc(s.acc12hr),
                    acc24hr: parseAcc(s.acc24hr),
                    acc48hr: parseAcc(s.acc48hr),
                    acc72hr: parseAcc(s.acc72hr),
                    acc96hr: parseAcc(s.acc96hr),
                    lastUpdate: s.datahoraUltimovalor,
                    type: 'pluviometric'
                };
            });
        } catch (error) {
            clearTimeout(timeout);
            console.warn(`[CEMADEN] getJson2 failed: ${error.message}`);
        }

        // Fallback ou enriquecimento de coordenadas via CEMADEN SWS (pcds-acum)
        const needsEnrichment = stations.length === 0 || stations.some(s => s.lat == null || s.lon == null);
        if (needsEnrichment && targetIbge) {
            const swsStations = await fetchCemadenSws();
            if (stations.length === 0) {
                stations = swsStations;
            } else if (swsStations.length > 0) {
                const swsById = new Map(swsStations.map(s => [s.id.toUpperCase(), s]));
                stations = stations.map(st => {
                    if (st.lat != null && st.lon != null) return st;
                    const key = String(st.id || '').toUpperCase();
                    const match = swsById.get(key) || swsById.get(`${key}A`) || swsById.get(key.replace(/[A-Z]$/, ''));
                    if (match && match.lat != null && match.lon != null) {
                        return { ...st, lat: match.lat, lon: match.lon };
                    }
                    return st;
                });
            }
        }

        return stations;
    };

    // --- FETCH ANA ---
    const fetchAna = async () => {
        let ANA_STATIONS = [];

        // Permite passar estações ANA customizadas do cliente via query param `ana_stations` (JSON)
        if (reqQuery.ana_stations) {
            try {
                const parsed = JSON.parse(String(reqQuery.ana_stations));
                if (Array.isArray(parsed)) {
                    ANA_STATIONS = parsed.filter(s => s && s.id && s.name);
                }
            } catch {
                ANA_STATIONS = [];
            }
        }

        // Estações ANA padrão apenas para Santa Maria de Jetibá
        if (ANA_STATIONS.length === 0 && isSmj) {
            ANA_STATIONS = [
                { id: "02040007", name: "SANTA MARIA DO JETIBÁ (Pluv)", type: "pluviometric" },
                { id: "02040047", name: "PCH RIO BONITO MONTANTE 1 (Pluv)", type: "pluviometric" },
                { id: "02040048", name: "PCH RIO BONITO BARRAMENTO (Pluv)", type: "pluviometric" },
                { id: "02040055", name: "PCH RIO BONITO JUSANTE (Pluv)", type: "pluviometric" },
                { id: "02040208", name: "POSSMOUSER (Pluv)", type: "pluviometric" },
                { id: "02040209", name: "SÃO JOÃO DE GARRAFÃO (Pluv)", type: "pluviometric" },
                { id: "57090000", name: "SÃO JOÃO DE GARRAFÃO", type: "fluviometric" },
                { id: "57100000", name: "PRÓXIMO EMATER", type: "fluviometric" },
                { id: "57115000", name: "SANTA MARIA DE JETIBÁ", type: "fluviometric" },
                { id: "57117000", name: "PCH RIO BONITO MONTANTE 2", type: "fluviometric" },
                { id: "57118000", name: "POSSMOUSER", type: "fluviometric" },
                { id: "57118080", name: "PCH RIO BONITO MONTANTE 1", type: "fluviometric" },
                { id: "57119000", name: "PCH RIO BONITO BARRAMENTO", type: "fluviometric" },
                { id: "57119500", name: "PCH RIO BONITO JUSANTE", type: "fluviometric" }
            ];
        }

        if (ANA_STATIONS.length === 0) return [];

        const anaPromises = ANA_STATIONS.map(async (station) => {
            try {
                let items = [];

                // === PRIMARY: ANA SOAP API (telemetriaws1 — no auth needed) ===
                try {
                    const endDate = new Date();
                    const startDate = new Date();
                    startDate.setDate(endDate.getDate() - 5); // 5 days back for 96h accumulation

                    const soapUrl = `https://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos?codEstacao=${station.id}&dataInicio=${fmtBR(startDate)}&dataFim=${fmtBR(endDate)}`;

                    const controller = new AbortController();
                    const timeout = setTimeout(() => controller.abort(), 15000);

                    const resSoap = await fetch(soapUrl, { signal: controller.signal });
                    clearTimeout(timeout);

                    if (resSoap.ok) {
                        const xml = await resSoap.text();
                        const matches = [...xml.matchAll(/<DadosHidrometereologicos[^>]*>([\s\S]*?)<\/DadosHidrometereologicos>/g)];
                        items = matches.map(m => {
                            const content = m[1];
                            const get = tag => (content.match(new RegExp(`<${tag}>(.*?)</${tag}>`)) || [])[1]?.trim() || "";
                            return {
                                DataHora: get("DataHora"),
                                Nivel: get("Nivel"),
                                Vazao: get("Vazao"),
                                Chuva: get("Chuva")
                            };
                        }).filter(i => i.DataHora);
                    }
                } catch (e) {
                    console.warn(`[ANA-SOAP] Station ${station.id} error: ${e.message}`);
                }

                // === FALLBACK: ANA REST API ===
                if (items.length === 0) {
                    try {
                        const identifier = process.env.ANA_IDENTIFICADOR;
                        const password = process.env.ANA_SENHA;

                        if (identifier && password) {
                            const endDate = new Date();
                            const startDate = new Date();
                            startDate.setDate(endDate.getDate() - 5);
                            const fmtISO = d => d.toISOString().split('T')[0];

                            const authUrl = `https://www.ana.gov.br/hidrowebservice/authenticate?identificador=${encodeURIComponent(identifier)}&senha=${encodeURIComponent(password)}`;
                            const authRes = await fetch(authUrl, { method: 'POST' });

                            if (authRes.ok) {
                                const authData = await authRes.json();
                                const token = authData?.token || authData?.access_token || '';

                                if (token) {
                                    const restUrl = `https://www.ana.gov.br/hidrowebservice/EstacoesTelemetricas/HidroinfoanaSerieTelemetricaAdotada/v1?codEstacao=${station.id}&dataInicio=${fmtISO(startDate)}&dataFim=${fmtISO(endDate)}`;

                                    const resRest = await fetch(restUrl, {
                                        headers: { 'Authorization': `Bearer ${token}` }
                                    });

                                    if (resRest.ok) {
                                        const jsonRest = await resRest.json();
                                        const restItems = jsonRest?.items || jsonRest || [];
                                        if (Array.isArray(restItems) && restItems.length > 0) {
                                            items = restItems.map(i => ({
                                                DataHora: i.DataHora || i.dataHora || '',
                                                Nivel: String(i.Nivel || i.nivel || ''),
                                                Vazao: String(i.Vazao || i.vazao || ''),
                                                Chuva: String(i.Chuva || i.chuva || '')
                                            })).filter(i => i.DataHora);
                                        }
                                    }
                                }
                            }
                        }
                    } catch (e) {
                        console.warn(`[ANA-REST] Station ${station.id} error: ${e.message}`);
                    }
                }

                // Process items
                const sortedItems = items.sort((a, b) => new Date(b.DataHora) - new Date(a.DataHora));
                const latest = sortedItems[0];

                if (!latest) throw new Error("Sem dados");

                const latestDate = new Date(latest.DataHora);

                const acc1hr = calcAccumulation(sortedItems, latestDate, 1);
                const acc3hr = calcAccumulation(sortedItems, latestDate, 3);
                const acc6hr = calcAccumulation(sortedItems, latestDate, 6);
                const acc12hr = calcAccumulation(sortedItems, latestDate, 12);
                const acc24hr = calcAccumulation(sortedItems, latestDate, 24);
                const acc48hr = calcAccumulation(sortedItems, latestDate, 48);
                const acc96hr = calcAccumulation(sortedItems, latestDate, 96);

                return {
                    id: station.id,
                    name: station.name,
                    type: station.type || "fluviometric",
                    isRealTime: true,
                    level: parseFloat(latest.Nivel || 0),
                    flow: parseFloat(latest.Vazao || 0),
                    acc1hr: parseFloat(acc1hr.toFixed(1)),
                    acc3hr: parseFloat(acc3hr.toFixed(1)),
                    acc6hr: parseFloat(acc6hr.toFixed(1)),
                    acc12hr: parseFloat(acc12hr.toFixed(1)),
                    acc24hr: parseFloat(acc24hr.toFixed(1)),
                    acc48hr: parseFloat(acc48hr.toFixed(1)),
                    acc96hr: parseFloat(acc96hr.toFixed(1)),
                    status: "Online",
                    lastUpdate: latest.DataHora
                };

            } catch (err) {
                console.error(`[ANA] Station ${station.id} total failure: ${err.message}`);
                // Return offline placeholder instead of throwing, so other stations still load
                return {
                    id: station.id,
                    name: station.name,
                    type: station.type || "fluviometric",
                    isRealTime: false,
                    status: "Offline",
                    level: 0,
                    flow: 0,
                    acc1hr: 0, acc3hr: 0, acc6hr: 0, acc12hr: 0,
                    acc24hr: 0, acc48hr: 0, acc96hr: 0,
                    lastUpdate: null
                };
            }
        });

        return Promise.all(anaPromises);
    };

    // --- COORDINATES MAPPING ---
    const STATION_COORDINATES = {
        // CEMADEN — Santa Maria de Jetibá (codestacao e idestacao numéricos do getJson2.php)
        '320455901': { lat: -20.067, lng: -40.840 }, // Alto Rio Possmoser
        '320455901A': { lat: -20.067, lng: -40.840 },
        '4284': { lat: -20.067, lng: -40.840 },
        '320455902': { lat: -20.019, lng: -40.760 }, // Vila de Jetibá
        '320455902A': { lat: -20.019, lng: -40.760 },
        '4285': { lat: -20.019, lng: -40.760 },
        '320455903': { lat: -20.156, lng: -40.941 }, // São João do Garrafão
        '320455903A': { lat: -20.156, lng: -40.941 },
        '6193': { lat: -20.156, lng: -40.941 },
        '320455904': { lat: -20.003, lng: -40.737 }, // São Luis
        '6194': { lat: -20.003, lng: -40.737 },
        '320455905': { lat: -20.056, lng: -40.689 }, // Baixo São Sebastião
        '6195': { lat: -20.056, lng: -40.689 },

        // ANA
        '02040007': { lat: -20.028, lng: -40.744 },
        '02040047': { lat: -20.049, lng: -40.748 },
        '02040048': { lat: -20.061, lng: -40.643 },
        '02040055': { lat: -20.057, lng: -40.617 },
        '02040208': { lat: -20.070, lng: -40.792 },
        '02040209': { lat: -20.147, lng: -40.960 },
        '57090000': { lat: -20.147, lng: -40.960 },
        '57100000': { lat: -20.052, lng: -40.764 },
        '57115000': { lat: -20.038, lng: -40.729 },
        '57117000': { lat: -20.114, lng: -40.815 },
        '57118000': { lat: -20.070, lng: -40.792 },
        '57118080': { lat: -20.049, lng: -40.748 },
        '57119000': { lat: -20.061, lng: -40.643 },
        '57119500': { lat: -20.057, lng: -40.617 },

        // CEMADEN — Itarana (ES)
        '7154': { lat: -19.99632, lng: -40.88827 },       // Morro do Cafezal (idestacao)
        '320290001A': { lat: -19.99632, lng: -40.88827 }, // Morro do Cafezal (codestacao)
        '320290001': { lat: -19.99632, lng: -40.88827 },

        // SEDE (Manual) - Optional helper if needed elsewhere
        'SEDE_DEFESA_CIVIL': { lat: -20.030, lng: -40.740 }
    };

    let approxCounter = 0;
    const injectCoords = (station) => {
        const sid = String(station.id || '').trim();
        const coords = STATION_COORDINATES[sid] || STATION_COORDINATES[`${sid}A`];
        let lat = (station.lat != null && Number.isFinite(station.lat)) ? station.lat : (coords?.lat ?? null);
        let lng = (station.lng != null && Number.isFinite(station.lng))
            ? station.lng
            : ((station.lon != null && Number.isFinite(station.lon)) ? station.lon : (coords?.lng ?? null));
        let approxCoords = false;

        // Se a estação veio do getJson2.php sem lat/lon e não está no mapa estático,
        // posiciona no centro do município (com leve deslocamento se houver múltiplas) para aparecer no mapa
        if ((lat == null || lng == null) && Number.isFinite(fallbackLat) && Number.isFinite(fallbackLng)) {
            const angle = approxCounter * 1.1;
            const radius = approxCounter === 0 ? 0 : 0.004 * Math.ceil(approxCounter / 4);
            lat = fallbackLat + Math.sin(angle) * radius;
            lng = fallbackLng + Math.cos(angle) * radius;
            approxCounter += 1;
            approxCoords = true;
        }

        return {
            ...station,
            lat,
            lng,
            lon: lng, // Alias for frontend compatibility
            approxCoords
        };
    };

    try {
        // Execute both fetches in parallel
        const [cemadenResult, anaResult] = await Promise.allSettled([
            fetchCemaden(),
            fetchAna()
        ]);

        const cemadenData = cemadenResult.status === 'fulfilled' ? cemadenResult.value : [];
        const anaData = anaResult.status === 'fulfilled' ? anaResult.value : [];

        const finalResult = [...cemadenData, ...anaData].map(injectCoords);

        response.status(200).json(finalResult);

    } catch (error) {
        console.error("Critical API Error:", error);
        response.status(500).json({ error: 'Failed to fetch data', details: error.message });
    }
}
