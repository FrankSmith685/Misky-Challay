import type { QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

const scene = (title: string) => ({
  content: 'VIDEO',
  title,
  message: 'Una experiencia especial para abrir desde tu codigo QR.',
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
  qr: { dark: '#003a60', light: '#ffffff', frame: 'LIGHT', label: 'Escanea y descubre', logo: 'BRAND', background: 'SOFT' },
  markers: [],
  layers: [],
});

const artifact = (input: {
  kind: 'AUDIO' | 'VIDEO_AUDIO';
  recipient: string;
  duration: number;
  audioUrl?: string | null;
  videoUrl?: string | null;
  headline: string;
  greeting: string;
  description: string;
}) => ({
  kind: input.kind,
  accessMode: 'DIRECT',
  recipient: input.recipient,
  duration: input.duration,
  audioAssetId: null,
  audioUrl: input.audioUrl ?? null,
  videoAssetId: null,
  videoUrl: input.videoUrl ?? null,
  hero: {
    eyebrow: 'Misky Challay · Experiencia privada',
    headline: input.headline,
    greeting: input.greeting,
    description: input.description,
  },
  dedication: {
    eyebrow: 'Dedicatoria especial',
    headline: `${input.recipient}, este es tu momento`,
    body: input.description,
  },
  card: {
    headline: 'Un detalle para recordar',
    message: 'Abre este enlace desde tu celular para vivir la experiencia completa.',
    signature: 'Con cariño, Misky Challay ♥',
  },
  scenes: [{
    id: 1,
    title: input.headline,
    subtitle: input.greeting,
    startTime: 0,
    endTime: input.duration,
    description: input.description,
    quote: 'Dale play a este momento especial.',
    ghibliAssetId: null,
    realAssetId: null,
  }],
  features: {
    directCardOnQr: true,
    showInternalHeader: false,
    showSharing: true,
    showDownloads: false,
    showDedicationActions: false,
  },
});

const templates = [
  {
    name: 'Audio sorpresa para Abril',
    artifactSlug: 'audio-abril',
    artifactJson: artifact({
      kind: 'AUDIO',
      recipient: 'Abril',
      duration: 187,
      audioUrl: '/experiences/audio/confi-02.mp3',
      headline: 'Abril, este es tu momento',
      greeting: 'Una canción preparada para ti',
      description: 'Una canción especial preparada para celebrar contigo y guardar este recuerdo.',
    }),
  },
  {
    name: 'Audio sorpresa para Gian Franco',
    artifactSlug: 'audio-gian-franco',
    artifactJson: artifact({
      kind: 'AUDIO',
      recipient: 'Gian Franco',
      duration: 125,
      audioUrl: '/experiences/audio/confi-01.mp3',
      headline: 'Gian Franco, este es tu momento',
      greeting: 'Un mensaje preparado para ti',
      description: 'Una canción especial preparada para celebrar contigo y guardar este recuerdo.',
    }),
  },
  {
    name: 'Video sorpresa para Patricia',
    artifactSlug: 'patricia-video',
    artifactJson: artifact({
      kind: 'VIDEO_AUDIO',
      recipient: 'Patricia',
      duration: 60,
      videoUrl: '/assets/aistudio/cumplea_os_patricia_57ba8347.mp4',
      headline: 'Video sorpresa para Patricia',
      greeting: 'Una celebración para recordar',
      description: 'Un video sorpresa con audio y controles de reproducción para abrir directamente desde el QR.',
    }),
  },
];

export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  for (const template of templates) {
    const [rows] = await q.sequelize.query(
      'SELECT id FROM experience_templates WHERE artifact_slug = :slug LIMIT 1',
      { replacements: { slug: template.artifactSlug } },
    );
    if ((rows as Array<{ id: number }>).length) continue;
    await q.bulkInsert('experience_templates', [{
      name: template.name,
      scene_json: JSON.stringify(scene(template.name)),
      artifact_slug: template.artifactSlug,
      artifact_json: JSON.stringify(template.artifactJson),
      is_active: true,
      version: 1,
      created_at: new Date(),
      updated_at: new Date(),
    }]);
  }
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await q.bulkDelete('experience_templates', {
    artifact_slug: templates.map((template) => template.artifactSlug),
  });
};
