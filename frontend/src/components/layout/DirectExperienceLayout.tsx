import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { RouteEffects } from './RouteEffects';
import { Header } from './Header';
import { Footer } from './Footer';
import { experiencesApi } from '@features/experiences/experiences.service';

/**
 * Shell for QR recipients: it renders only the experience itself.
 *
 * This is intentionally a presentation boundary, not an access-control
 * boundary. Anyone with the URL can still open the experience, but the page
 * does not expose the shop navigation, account actions or footer links.
 */
const resolveArtifactSlug = (pathname: string): string | null => {
  const direct = pathname.match(/^\/experiencias\/(audio-abril|audio-gian-franco|patricia-video|renzo)$/);
  if (direct) return direct[1];
  const generic = pathname.match(/^\/experiencias\/(?:audio|plantillas)\/([a-z0-9-]+)$/);
  return generic?.[1] ?? null;
};

export const DirectExperienceLayout = () => {
  const { pathname } = useLocation();
  const slug = resolveArtifactSlug(pathname);
  const [standard, setStandard] = useState(false);

  useEffect(() => {
    let active = true;
    setStandard(false);
    if (!slug) return () => { active = false; };
    void experiencesApi.artifact(slug).then((response) => {
      if (active) setStandard(response.artifact?.accessMode === 'STANDARD');
    }).catch(() => undefined);
    return () => { active = false; };
  }, [slug]);

  if (standard) {
    return (
      <div className="public-shell flex min-h-screen flex-col">
        <RouteEffects />
        <a href="#main-content" className="skip-link">Saltar al contenido</a>
        <Header />
        <main id="main-content" className="flex-1" tabIndex={-1}><Outlet /></main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="direct-experience-shell min-h-screen bg-surface-muted">
      <RouteEffects />
      <a href="#main-content" className="skip-link">Saltar al contenido</a>
      <div id="main-content" className="flex min-h-screen w-full items-start justify-center sm:items-center" tabIndex={-1}>
        <Outlet />
      </div>
    </div>
  );
};
