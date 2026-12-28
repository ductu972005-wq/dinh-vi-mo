import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile?.(path.join(__dirname, '.env'));
} catch (err) {
  if (err?.code !== 'ENOENT') throw err;
}

const app = express();
app.use(express.json({ limit: '10kb' }));

const TRAVEL_MODES = new Set(['DRIVE', 'WALK', 'BICYCLE', 'TRANSIT', 'TWO_WHEELER']);
const MODE_ALIAS = { DRIVING: 'DRIVE', WALKING: 'WALK', BICYCLING: 'BICYCLE' };
const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,256}$/;

const toLatLng = (c) => {
  const latitude = Number(c?.latitude ?? c?.lat);
  const longitude = Number(c?.longitude ?? c?.lng);
  return Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
};

const toWaypoint = (w) => {
  if (typeof w === 'string' && w.trim() && w.length <= 300) {
    return { address: w.trim() };
  }
  const placeId = typeof w?.placeId === 'string' ? w.placeId.replace(/^places\//, '') : '';
  if (PLACE_ID_RE.test(placeId)) return { placeId };
  const latLng = toLatLng(w);
  return latLng ? { location: { latLng } } : null;
};

async function forwardMaps(res, { url, fieldMask, body }) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'Chưa cấu hình GOOGLE_MAPS_API_KEY trên máy chủ để tìm địa điểm và chỉ đường trong bản đồ.',
    });
  }
  try {
    const resp = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        'X-Goog-Api-Key': apiKey,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return res.status(resp.status).json({
        error: data?.error?.message ?? data?.error_message ?? 'Không thể kết nối dịch vụ bản đồ.',
      });
    }
    return res.status(200).json(data);
  } catch {
    return res.status(502).json({ error: 'Không thể kết nối tới Google Maps API.' });
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/geocode', (req, res) => {
  const address = typeof req.query?.address === 'string' ? req.query.address.trim() : '';
  if (!address || address.length > 300) {
    return res.status(400).json({ error: 'Cần nhập địa chỉ hợp lệ (1–300 ký tự).' });
  }
  const u = new URL('https://geocode.googleapis.com/v4/geocode/address');
  u.searchParams.set('address.addressLines', address);
  u.searchParams.set('languageCode', 'vi');
  return forwardMaps(res, {
    url: u.toString(),
    fieldMask: 'results.placeId,results.formattedAddress,results.location,results.viewport',
  });
});

app.get('/api/reverse-geocode', (req, res) => {
  const latLng = toLatLng({ lat: req.query?.lat, lng: req.query?.lng });
  if (!latLng) {
    return res.status(400).json({ error: 'Tọa độ lat/lng không hợp lệ.' });
  }
  const u = new URL(
    `https://geocode.googleapis.com/v4/geocode/location/${latLng.latitude},${latLng.longitude}`
  );
  u.searchParams.set('languageCode', 'vi');
  return forwardMaps(res, {
    url: u.toString(),
    fieldMask: 'results.placeId,results.formattedAddress,results.location',
  });
});

app.post('/api/places/autocomplete', (req, res) => {
  const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
  if (input.length < 2 || input.length > 200) {
    return res.status(400).json({ error: 'Từ khóa tìm kiếm cần từ 2–200 ký tự.' });
  }
  const sessionToken =
    typeof req.body?.sessionToken === 'string' && req.body.sessionToken.length <= 128
      ? req.body.sessionToken
      : undefined;
  return forwardMaps(res, {
    url: 'https://places.googleapis.com/v1/places:autocomplete',
    fieldMask: 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text',
    body: {
      input,
      languageCode: 'vi',
      ...(sessionToken ? { sessionToken } : {}),
    },
  });
});

app.get('/api/places/:placeId', (req, res) => {
  const placeId = String(req.params.placeId).replace(/^places\//, '');
  if (!PLACE_ID_RE.test(placeId)) {
    return res.status(400).json({ error: 'Mã địa điểm không hợp lệ.' });
  }
  const u = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
  u.searchParams.set('languageCode', 'vi');
  if (typeof req.query.sessionToken === 'string' && req.query.sessionToken.length <= 128) {
    u.searchParams.set('sessionToken', req.query.sessionToken);
  }
  return forwardMaps(res, {
    url: u.toString(),
    fieldMask: 'id,displayName,formattedAddress,location,viewport',
  });
});

app.post('/api/routes', (req, res) => {
  const origin = toWaypoint(req.body?.origin);
  const destination = toWaypoint(req.body?.destination);
  const raw =
    req.body?.travelMode === undefined
      ? 'WALK'
      : typeof req.body.travelMode === 'string'
        ? req.body.travelMode.toUpperCase()
        : '';
  const travelMode = MODE_ALIAS[raw] ?? raw;
  if (!origin || !destination || !TRAVEL_MODES.has(travelMode)) {
    return res.status(400).json({ error: 'Cần điểm đi, điểm đến và phương thức di chuyển hợp lệ.' });
  }
  return forwardMaps(res, {
    url: 'https://routes.googleapis.com/directions/v2:computeRoutes',
    fieldMask: 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
    body: { origin, destination, travelMode, languageCode: 'vi' },
  });
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

const portArg = process.argv.find((a) => a.startsWith('--port='))?.split('=')[1];
const port = Number(process.env.PORT || portArg) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
