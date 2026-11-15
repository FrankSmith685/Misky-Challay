import type { QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

const DEFAULT_SCENE = {
  content: 'VIDEO',
  title: 'Audio sorpresa para Patricia',
  message: 'Un mensaje especial accesible mediante un código QR.',
  color: '#0b75b5',
  scale: 1,
  position: { x: 0, y: 0, z: 0 },
  rotation: 0,
  modelAssetId: null,
  videoAssetId: null,
  audioAssetId: null,
  targetImageAssetId: null,
  targetAssetId: null,
  animationIndex: 0,
  videoOnTarget: false,
  recognitionLabel: 'la tarjeta',
  appearance: { preset: 'PASTRY', exposure: 1, ambientIntensity: 1.8, keyIntensity: 2.3, roughness: 0.62, metalness: 0, environment: 'ROOM', toneMapping: 'ACES' },
  camera: { autoRotate: true, autoRotateSpeed: 0.65, fov: 38, distance: 2.4 },
  qr: { dark: '#003a60', light: '#ffffff', frame: 'LIGHT', label: 'Escanea y escucha', logo: 'BRAND', background: 'SOFT' },
  markers: [],
  layers: [],
};

const AUDIO_ARTIFACT = {
  kind: 'VIDEO_AUDIO',
  accessMode: 'DIRECT',
  recipient: 'Patricia',
  duration: 60,
  audioAssetId: null,
  audioUrl: '/experiences/audio/patricia-audio.mp4',
  videoAssetId: null,
  videoUrl: '/experiences/audio/patricia-audio.mp4',
  hero: {
    eyebrow: 'Un mensaje especial de Misky Challay',
    headline: 'Un recuerdo para escuchar una y otra vez',
    greeting: 'Para Patricia, con mucho cariño',
    description: 'Escucha este saludo preparado para celebrar un momento importante. Toca reproducir y deja que la música acompañe la dedicatoria.',
  },
  dedication: {
    eyebrow: 'Dedicatoria especial',
    headline: 'Los recuerdos más bonitos también se guardan en una voz.',
    body: 'Este audio forma parte de una experiencia que llega con tu celebración. Compártelo con tu familia y vuelve a escucharlo cuando quieras.',
  },
  card: {
    headline: 'Un detalle para recordar',
    message: 'Escanea el código QR de tu tarjeta para abrir este mensaje especial directamente desde el celular.',
    signature: 'Con cariño, Misky Challay ♥',
  },
  scenes: [{ id: 1, title: 'Mensaje para Patricia', subtitle: 'Una dedicatoria hecha para escuchar', startTime: 0, endTime: 60, description: 'Un saludo sonoro para acompañar la celebración.', quote: 'Dale play a este momento especial.', ghibliAssetId: null, realAssetId: null }],
  features: { directCardOnQr: true, showInternalHeader: false, showSharing: true, showDownloads: false, showDedicationActions: false },
};

export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const [rows] = await q.sequelize.query(
    "SELECT id FROM experience_templates WHERE artifact_slug = 'audio-patricia' LIMIT 1",
  );
  if ((rows as Array<{ id: number }>).length) return;
  await q.bulkInsert('experience_templates', [{
    name: 'Audio sorpresa para Patricia',
    scene_json: JSON.stringify(DEFAULT_SCENE),
    artifact_slug: 'audio-patricia',
    artifact_json: JSON.stringify(AUDIO_ARTIFACT),
    is_active: true,
    version: 1,
    created_at: new Date(),
    updated_at: new Date(),
  }]);
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await q.bulkDelete('experience_templates', { artifact_slug: 'audio-patricia' });
};

