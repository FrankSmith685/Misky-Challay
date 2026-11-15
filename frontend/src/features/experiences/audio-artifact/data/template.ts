import type { ExperienceArtifactConfig } from '../../experiences.service';

/**
 * Plantilla local basada en el reproductor vertical entregado para Patricia.
 * La fuente estática permite probar el flujo sin esperar a que se cargue un
 * MP3/M4A en la biblioteca global; en producción el audioAssetId tiene prioridad.
 */
export const AUDIO_TEMPLATE = {
  slug: 'audio-patricia',
  kind: 'VIDEO_AUDIO' as const,
  accessMode: 'DIRECT' as const,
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
    description:
      'Escucha este saludo preparado para celebrar un momento importante. Toca reproducir y deja que la música acompañe la dedicatoria.',
  },
  dedication: {
    eyebrow: 'Dedicatoria especial',
    headline: 'Los recuerdos más bonitos también se guardan en una voz.',
    body:
      'Este audio forma parte de una experiencia que llega con tu celebración. Compártelo con tu familia y vuelve a escucharlo cuando quieras.',
  },
  card: {
    headline: 'Un detalle para recordar',
    message:
      'Escanea el código QR de tu tarjeta para abrir este mensaje especial directamente desde el celular.',
    signature: 'Con cariño, Misky Challay ♥',
  },
  scenes: [
    {
      id: 1,
      title: 'Mensaje para Patricia',
      subtitle: 'Una dedicatoria hecha para escuchar',
      startTime: 0,
      endTime: 60,
      description: 'Un saludo sonoro para acompañar la celebración.',
      quote: 'Dale play a este momento especial.',
      ghibliAssetId: null,
      realAssetId: null,
    },
  ],
  features: {
    directCardOnQr: true,
    showInternalHeader: false,
    showSharing: true,
    showDownloads: false,
    showDedicationActions: false,
  },
} satisfies ExperienceArtifactConfig & { slug: string };

export type AudioRuntimeTemplate = ExperienceArtifactConfig & { slug: string };

export const mergeAudioTemplate = (
  slug: string,
  remote: ExperienceArtifactConfig | null | undefined,
): AudioRuntimeTemplate => ({
  ...AUDIO_TEMPLATE,
  ...(remote ?? {}),
  kind: remote?.kind ?? AUDIO_TEMPLATE.kind,
  slug,
  audioUrl: remote?.audioUrl ?? AUDIO_TEMPLATE.audioUrl,
  videoUrl: remote?.videoUrl ?? AUDIO_TEMPLATE.videoUrl,
});

export const buildAudioArtifactUrl = (origin: string, slug = AUDIO_TEMPLATE.slug, view: 'experience' | 'card' = 'experience') => {
  const base = `${origin.replace(/\/$/, '')}/experiencias/audio/${slug}`;
  return view === 'card' ? `${base}?vista=tarjeta` : base;
};

