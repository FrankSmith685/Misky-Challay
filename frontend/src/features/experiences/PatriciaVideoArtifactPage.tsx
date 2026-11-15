import { useEffect, useState } from 'react';
import { experiencesApi, publicArtifactAssetUrl, type ExperienceArtifactConfig } from './experiences.service';
import OriginalPatriciaVideoArtifact from './patricia-video-artifact/App';

/** Contenedor de integración: el código del artefacto original permanece intacto. */
export default function PatriciaVideoArtifactPage() {
  const [template, setTemplate] = useState<ExperienceArtifactConfig | null>(null);
  useEffect(() => {
    let active = true;
    void experiencesApi.artifact('patricia-video').then((response) => {
      if (active && response.artifact) setTemplate(response.artifact);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const videoSrc = template?.videoAssetId
    ? publicArtifactAssetUrl('patricia-video', template.videoAssetId)
    : template?.videoUrl ?? '/assets/aistudio/cumplea_os_patricia_57ba8347.mp4';
  const recipient = template?.recipient || 'Patricia';
  return <section aria-label={`Video sorpresa para ${recipient}`}><OriginalPatriciaVideoArtifact videoSrc={videoSrc} recipient={recipient} eyebrow={template?.hero.eyebrow} greeting={template?.hero.greeting} shareTitle={template?.hero.headline} shareMessage={template?.hero.description} /></section>;
}

