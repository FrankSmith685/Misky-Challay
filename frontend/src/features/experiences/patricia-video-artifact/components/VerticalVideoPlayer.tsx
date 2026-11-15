import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Link2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';

type PlayerStage = 'idle' | 'loading' | 'playing' | 'paused' | 'ended';

const LOGO_SRC = '/brand/misky-challay-wordmark.png';
const CAKE_BG_SRC = '/assets/aistudio/Gemini_Generated_Image_z32qq1z32qq1z32q_c9ebb547.jpg';
const VIDEO_SRC = '/assets/aistudio/cumplea_os_patricia_57ba8347.mp4';
const FAKE_LOAD_DURATION_MS = 1400;
const SHARE_TITLE = 'Misky Challay · 50 Años de Patricia';
const SHARE_MESSAGE = 'Mira este video sorpresa por los 50 años de Patricia hecho por Misky Challay:';

export type VerticalVideoPlayerProps = {
  videoSrc?: string;
  recipient?: string;
  eyebrow?: string;
  greeting?: string;
  shareTitle?: string;
  shareMessage?: string;
};
function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function VerticalVideoPlayer({
  videoSrc = VIDEO_SRC,
  recipient = 'Patricia',
  eyebrow = 'Edición Especial',
  greeting = '50 Años',
  shareTitle = SHARE_TITLE,
  shareMessage = SHARE_MESSAGE,
}: VerticalVideoPlayerProps) {
  const shouldReduceMotion = useReducedMotion();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const loadingRafRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const shareNoticeTimerRef = useRef<number | null>(null);

  const [stage, setStage] = useState<PlayerStage>('idle');
  const [loadProgress, setLoadProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [cakeError, setCakeError] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [videoPrepared, setVideoPrepared] = useState(false);
  const initialLoadStartedRef = useRef(false);
  const autoStartAttemptedRef = useRef(false);
  const [tapFeedback, setTapFeedback] = useState<'play' | 'pause' | null>(null);
  const [audioBlockedHint, setAudioBlockedHint] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<'copied' | 'instagram' | null>(null);

  const clearHideTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(() => {
    clearHideTimer();
    hideControlsTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 2600);
  }, [clearHideTimer]);

  const revealControls = useCallback(
    (autoHide = true) => {
      setControlsVisible(true);
      if (autoHide) {
        scheduleHideControls();
      } else {
        clearHideTimer();
      }
    },
    [clearHideTimer, scheduleHideControls]
  );

  // After the QR preparation finishes, start the video muted when the browser
  // allows it. The visitor can activate sound from the visible control; if the
  // browser blocks even muted autoplay, the normal Play screen remains ready.
  useEffect(() => {
    if (!videoPrepared || stage !== 'idle' || autoStartAttemptedRef.current) return;
    autoStartAttemptedRef.current = true;
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    void video.play()
      .then(() => {
        setIsMuted(true);
        setAudioBlockedHint(true);
        setStage('playing');
        revealControls(true);
      })
      .catch(() => {
        setStage('idle');
      });
  }, [revealControls, stage, videoPrepared]);

  const showCenterFeedback = useCallback((type: 'play' | 'pause') => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setTapFeedback(type);
    feedbackTimerRef.current = window.setTimeout(() => {
      setTapFeedback(null);
    }, 520);
  }, []);

  // Cleanup timers and animation frames on unmount
  useEffect(() => {
    return () => {
      clearHideTimer();
      if (loadingRafRef.current !== null) {
        cancelAnimationFrame(loadingRafRef.current);
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (shareNoticeTimerRef.current !== null) {
        window.clearTimeout(shareNoticeTimerRef.current);
      }
    };
  }, [clearHideTimer]);

  // QR/direct entry: prepare the video first so the visitor sees the artifact
  // loading state before the play action, while respecting mobile autoplay rules.
  useEffect(() => {
    if (initialLoadStartedRef.current) return;
    initialLoadStartedRef.current = true;
    const video = videoRef.current;
    if (!video) return;

    setStage('loading');
    setLoadProgress(0);
    video.load();
    let completed = false;
    const finishPreparation = () => {
      if (completed) return;
      completed = true;
      if (loadingRafRef.current !== null) {
        cancelAnimationFrame(loadingRafRef.current);
        loadingRafRef.current = null;
      }
      setVideoPrepared(true);
      setStage('idle');
      setLoadProgress(100);
    };
    const fallbackTimer = window.setTimeout(finishPreparation, FAKE_LOAD_DURATION_MS + 300);
    const startedAt = performance.now();
    const step = (now: number) => {
      const rawRatio = Math.min((now - startedAt) / FAKE_LOAD_DURATION_MS, 1);
      const easedRatio = rawRatio < 0.85
        ? (rawRatio / 0.85) * 0.9
        : 0.9 + ((rawRatio - 0.85) / 0.15) * 0.1;
      setLoadProgress(Math.min(Math.round(easedRatio * 100), 100));
      if (rawRatio < 1) {
        loadingRafRef.current = requestAnimationFrame(step);
        return;
      }
      finishPreparation();
    };
    loadingRafRef.current = requestAnimationFrame(step);
    return () => {
      initialLoadStartedRef.current = false;
      window.clearTimeout(fallbackTimer);
      if (loadingRafRef.current !== null) {
        cancelAnimationFrame(loadingRafRef.current);
        loadingRafRef.current = null;
      }
    };
  }, []);

  const showShareNotice = useCallback((type: 'copied' | 'instagram') => {
    if (shareNoticeTimerRef.current !== null) {
      window.clearTimeout(shareNoticeTimerRef.current);
    }
    setShareFeedback(type);
    shareNoticeTimerRef.current = window.setTimeout(() => {
      setShareFeedback(null);
    }, 4500);
  }, []);

  const copyShareUrl = useCallback(async (url: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }, []);

  const getShareUrl = useCallback(() => {
    if (typeof window === 'undefined') return '';
    return window.location.href;
  }, []);

  const handleCopyLink = useCallback(async () => {
    const url = getShareUrl();
    if (!url) return;
    const copied = await copyShareUrl(url);
    if (copied) {
      showShareNotice('copied');
    }
  }, [copyShareUrl, getShareUrl, showShareNotice]);

  const handleInstagramShare = useCallback(async () => {
    const url = getShareUrl();
    if (!url) return;

    await copyShareUrl(url);

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareMessage,
          url,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }

    showShareNotice('instagram');
  }, [copyShareUrl, getShareUrl, showShareNotice]);

  // Sync fullscreen status
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const beginVideoPlayback = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    try {
      video.currentTime = 0;
      video.muted = isMuted;
      await video.play();
      setStage('playing');
      setAudioBlockedHint(false);
      revealControls(true);
    } catch {
      // Fallback for strict mobile autoplay policies after async delay
      try {
        video.muted = true;
        setIsMuted(true);
        await video.play();
        setStage('playing');
        setAudioBlockedHint(true);
        revealControls(true);
      } catch {
        setStage('paused');
        revealControls(false);
      }
    }
  }, [isMuted, revealControls]);

  const handleStartSequence = useCallback(() => {
    if (stage === 'loading') return;

    if (videoPrepared) {
      setVideoError(false);
      setAudioBlockedHint(false);
      void beginVideoPlayback();
      return;
    }

    setVideoError(false);
    setLoadProgress(0);
    setStage('loading');

    // Unlock video element within direct user gesture for mobile Safari/Chrome
    const video = videoRef.current;
    if (video) {
      video.load();
      video.muted = false;
      const unlockPromise = video.play();
      if (unlockPromise !== undefined) {
        unlockPromise
          .then(() => {
            video.pause();
            video.currentTime = 0;
          })
          .catch(() => {
            // Will handle cleanly in beginVideoPlayback if blocked
          });
      }
    }

    const startTimestamp = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTimestamp;
      const rawRatio = Math.min(elapsed / FAKE_LOAD_DURATION_MS, 1);
      // Smooth progressive curve: fast initial response, calm steady finish
      const easedRatio =
        rawRatio < 0.85
          ? (rawRatio / 0.85) * 0.9
          : 0.9 + ((rawRatio - 0.85) / 0.15) * 0.1;

      setLoadProgress(Math.min(Math.round(easedRatio * 100), 100));

      if (rawRatio < 1) {
        loadingRafRef.current = requestAnimationFrame(step);
      } else {
        loadingRafRef.current = null;
        void beginVideoPlayback();
      }
    };

    if (loadingRafRef.current !== null) {
      cancelAnimationFrame(loadingRafRef.current);
    }
    loadingRafRef.current = requestAnimationFrame(step);
  }, [beginVideoPlayback, stage, videoPrepared]);

  const handleTogglePlayPause = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    if (stage === 'playing') {
      video.pause();
      setStage('paused');
      revealControls(false);
      showCenterFeedback('pause');
    } else if (stage === 'paused') {
      try {
        await video.play();
        setStage('playing');
        revealControls(true);
        showCenterFeedback('play');
      } catch {
        setStage('paused');
      }
    } else if (stage === 'ended') {
      await beginVideoPlayback();
    }
  }, [beginVideoPlayback, revealControls, showCenterFeedback, stage]);

  const handleReplayDirect = useCallback(async () => {
    setAudioBlockedHint(false);
    await beginVideoPlayback();
  }, [beginVideoPlayback]);

  const handleResetToLogo = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = 0;
    }
    clearHideTimer();
    setCurrentTime(0);
    setStage('idle');
    setControlsVisible(true);
  }, [clearHideTimer]);

  const handleToggleMute = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const video = videoRef.current;
      if (!video) return;
      const nextMuted = !isMuted;
      video.muted = nextMuted;
      setIsMuted(nextMuted);
      if (!nextMuted) {
        setAudioBlockedHint(false);
      }
      if (stage === 'playing') {
        revealControls(true);
      }
    },
    [isMuted, revealControls, stage]
  );

  const handleToggleFullscreen = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      const target = containerRef.current;
      if (!target) return;

      try {
        if (!document.fullscreenElement) {
          await target.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        // Fallback for iOS Safari native video fullscreen if container fullscreen is unsupported
        const video = videoRef.current as (HTMLVideoElement & {
          webkitEnterFullscreen?: () => void;
        }) | null;
        if (video?.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
        }
      }

      if (stage === 'playing') {
        revealControls(true);
      }
    },
    [revealControls, stage]
  );

  const scrubToClientX = useCallback(
    (clientX: number) => {
      const bar = progressBarRef.current;
      const video = videoRef.current;
      if (!bar || !video || !duration) return;

      const rect = bar.getBoundingClientRect();
      const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
      const nextTime = ratio * duration;
      video.currentTime = nextTime;
      setCurrentTime(nextTime);
    },
    [duration]
  );

  const handleScrubPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsScrubbing(true);
      clearHideTimer();
      scrubToClientX(e.clientX);
    },
    [clearHideTimer, scrubToClientX]
  );

  const handleScrubPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isScrubbing) return;
      e.stopPropagation();
      scrubToClientX(e.clientX);
    },
    [isScrubbing, scrubToClientX]
  );

  const handleScrubPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isScrubbing) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setIsScrubbing(false);
      if (stage === 'playing') {
        scheduleHideControls();
      }
    },
    [isScrubbing, scheduleHideControls, stage]
  );

  const handleStageTap = useCallback(() => {
    if (stage !== 'playing' && stage !== 'paused') return;
    if (!controlsVisible) {
      revealControls(stage === 'playing');
      return;
    }
    void handleTogglePlayPause();
  }, [controlsVisible, handleTogglePlayPause, revealControls, stage]);

  const progressRatio = duration > 0 ? Math.min(currentTime / duration, 1) : 0;
  const loadingMessage =
    loadProgress < 55 ? 'Preparando tu sorpresa...' : 'Casi listo...';

  return (
    <div
      ref={containerRef}
      className={[
        'relative overflow-hidden select-none bg-surface',
        isFullscreen
          ? 'w-full h-full rounded-none border-0 shadow-none'
          : 'w-full h-[100dvh] sm:w-[min(410px,92vw)] sm:h-auto sm:aspect-[9/16] sm:max-h-[min(860px,90dvh)] sm:rounded-[32px] sm:border sm:border-line sm:shadow-e3',
      ].join(' ')}
    >
      {/* Underlying vertical video surface */}
      <video
        ref={videoRef}
        src={videoSrc}
        playsInline
        preload="auto"
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
        }}
        onTimeUpdate={(e) => {
          if (!isScrubbing) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onEnded={() => {
          clearHideTimer();
          setStage('ended');
          setControlsVisible(true);
        }}
        onError={() => {
          setVideoError(true);
        }}
        className={[
          'absolute inset-0 h-full w-full object-cover bg-ink transition-opacity duration-500 ease-out',
          stage === 'playing' || stage === 'paused' ? 'opacity-100' : 'opacity-0 pointer-events-none',
        ].join(' ')}
      />

      {/* Interactive video tap area & minimalist controls */}
      {(stage === 'playing' || stage === 'paused') && (
        <div
          role="region"
          aria-label="Controles de reproducción de video"
          onClick={handleStageTap}
          className="absolute inset-0 z-10 cursor-pointer"
        >
          {/* Top gradient scrim + minimal header */}
          <div
            className={[
              'absolute inset-x-0 top-0 pt-[max(14px,env(safe-area-inset-top))] pb-10 px-4',
              'bg-gradient-to-b from-black/60 via-black/25 to-transparent',
              'flex items-center justify-between transition-opacity duration-300',
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none',
            ].join(' ')}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={handleResetToLogo}
              aria-label="Volver a la portada"
              className="min-h-[44px] flex items-center text-left text-sm font-medium tracking-tight text-white/95 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-lg px-1"
            >
              Misky Challay
            </button>

            <div className="flex items-center gap-1">
              {audioBlockedHint && isMuted && (
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="min-h-[44px] px-3 mr-1 rounded-full bg-surface/95 text-ink text-xs font-medium shadow-sm active:scale-95 transition-transform whitespace-nowrap shrink-0"
                >
                  Activar sonido
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/90 hover:text-white hover:bg-surface/10 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/90 hover:text-white hover:bg-surface/10 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-5 h-5" />
                ) : (
                  <Maximize2 className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>

          {/* Subtle center tap feedback or paused play affordance */}
          <AnimatePresence>
            {(tapFeedback || stage === 'paused') && (
              <motion.div
                key={tapFeedback ?? 'paused-center'}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.08 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <div className="w-16 h-16 rounded-full bg-black/45 backdrop-blur-md border border-white/20 flex items-center justify-center text-white shadow-lg">
                  {tapFeedback === 'pause' || stage === 'paused' ? (
                    <Play className="w-7 h-7 fill-white translate-x-0.5" />
                  ) : (
                    <Pause className="w-7 h-7 fill-white" />
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom gradient scrim + scrubbable progress + transport controls */}
          <div
            className={[
              'absolute inset-x-0 bottom-0 pt-14 pb-[max(16px,env(safe-area-inset-bottom))] px-4',
              'bg-gradient-to-t from-black/80 via-black/40 to-transparent',
              'transition-opacity duration-300',
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none',
            ].join(' ')}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Scrub bar with generous 44px touch hitbox */}
            <div
              ref={progressBarRef}
              role="slider"
              aria-label="Progreso del video"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
              onPointerDown={handleScrubPointerDown}
              onPointerMove={handleScrubPointerMove}
              onPointerUp={handleScrubPointerUp}
              onPointerCancel={handleScrubPointerUp}
              className="relative h-11 w-full flex items-center cursor-pointer touch-none"
            >
              <div
                className={[
                  'relative w-full rounded-full bg-surface/30 overflow-visible transition-all duration-150',
                  isScrubbing ? 'h-1.5' : 'h-[3px]',
                ].join(' ')}
              >
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-surface"
                  style={{ width: `${progressRatio * 100}%` }}
                />
                <div
                  className={[
                    'absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-surface shadow-md transition-transform duration-150',
                    isScrubbing ? 'w-4 h-4 scale-100' : 'w-3 h-3 scale-90',
                  ].join(' ')}
                  style={{ left: `${progressRatio * 100}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between -mt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleTogglePlayPause()}
                  aria-label={stage === 'playing' ? 'Pausar' : 'Reproducir'}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white hover:bg-surface/10 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  {stage === 'playing' ? (
                    <Pause className="w-5 h-5 fill-white" />
                  ) : (
                    <Play className="w-5 h-5 fill-white translate-x-0.5" />
                  )}
                </button>

                <span className="text-xs font-medium text-white/90 tabular-nums tracking-tight">
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleReplayDirect()}
                aria-label="Reiniciar video"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/85 hover:text-white hover:bg-surface/10 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <RotateCcw className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Start Screen (Cake Background), 4s Subtle Brand-Logo Loading Veil, and End Screen */}
      <AnimatePresence>
        {(stage === 'idle' || stage === 'loading' || stage === 'ended') && (
          <motion.div
            key="logo-curtain"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{
              opacity: 0,
              scale: shouldReduceMotion ? 1 : 1.03,
              transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] },
            }}
            onClick={stage === 'idle' ? handleStartSequence : undefined}
            className={[
              'absolute inset-0 z-20 flex flex-col items-center justify-between overflow-hidden bg-surface',
              'px-6 pt-[max(28px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))]',
              stage === 'idle' ? 'cursor-pointer' : '',
            ].join(' ')}
          >
            {/* Full-bleed Cake Background for Start Screen & Softly Blurred Backdrop for Loading */}
            {(stage === 'idle' || stage === 'loading') && (
              <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
                {!cakeError ? (
                  <motion.img
                    src={CAKE_BG_SRC}
                    alt="Torta de celebración 50 años"
                    referrerPolicy="no-referrer"
                    onError={() => setCakeError(true)}
                    animate={
                      stage === 'loading'
                        ? {
                            scale: shouldReduceMotion ? 1 : 1.08,
                            filter: 'blur(20px)',
                            opacity: 0.38,
                          }
                        : {
                            scale: 1,
                            filter: 'blur(0px)',
                            opacity: 1,
                          }
                    }
                    transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full w-full object-cover object-center select-none"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-b from-accent-100 via-accent-50 to-brand-100" />
                )}

                {/* Scrims for idle cake legibility */}
                <motion.div
                  animate={{ opacity: stage === 'idle' ? 1 : 0 }}
                  transition={{ duration: 0.45 }}
                  className="absolute inset-0"
                >
                  <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/35 via-black/10 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-brand-900/85 via-brand-900/40 to-transparent" />
                </motion.div>

                {/* Luminous warm-ivory frosted veil during 4s loading */}
                <motion.div
                  initial={false}
                  animate={{ opacity: stage === 'loading' ? 1 : 0 }}
                  transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute inset-0 bg-surface/80 backdrop-blur-md"
                />
              </div>
            )}

            {/* Subtle champagne ambient highlight on End Screen */}
            {stage === 'ended' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(circle_at_50%_24%,rgba(229,179,92,0.16),transparent_62%)]"
              />
            )}

            {/* Top quiet editorial line */}
            <motion.div
              initial={{ opacity: 0, y: shouldReduceMotion ? 0 : -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className={[
                'relative z-10 flex items-center gap-2 text-xs font-medium tracking-wide transition-colors duration-500',
                stage === 'idle' ? 'text-white/90 drop-shadow-sm' : 'text-ink-muted',
              ].join(' ')}
            >
              <span>{eyebrow}</span>
              <span aria-hidden="true">·</span>
              <span>{greeting}</span>
            </motion.div>

            {/* Center Stage: Unobstructed Cake on Idle; Subtle Brand Logo Reveal on Loading; Logo on Ended */}
            <div className="relative z-10 w-full flex flex-col items-center justify-center my-auto py-2">
              <AnimatePresence mode="wait">
                {stage === 'loading' && (
                  <motion.div
                    key="loading-logo-stage"
                    initial={{
                      opacity: 0,
                      scale: shouldReduceMotion ? 1 : 0.94,
                      filter: shouldReduceMotion ? 'blur(0px)' : 'blur(8px)',
                    }}
                    animate={{
                      opacity: 1,
                      scale: 1,
                      filter: 'blur(0px)',
                    }}
                    exit={{
                      opacity: 0,
                      scale: shouldReduceMotion ? 1 : 1.03,
                    }}
                    transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                    className="relative flex items-center justify-center w-full max-w-[300px] aspect-square"
                  >
                    {/* Soft radial glow so mix-blend-multiply keeps logo bright and seamless */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-4 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.96)_42%,rgba(255,255,255,0.45)_72%,transparent_100%)]"
                    />

                    {/* Subtle orbital champagne-gold progress ring */}
                    <svg
                      viewBox="0 0 280 280"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
                    >
                      <circle
                        cx="140"
                        cy="140"
                        r="130"
                        fill="none"
                        stroke="rgba(196, 154, 72, 0.16)"
                        strokeWidth="1.25"
                      />
                      <circle
                        cx="140"
                        cy="140"
                        r="130"
                        fill="none"
                        stroke="rgba(184, 134, 45, 0.75)"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 130}
                        strokeDashoffset={
                          2 * Math.PI * 130 * (1 - loadProgress / 100)
                        }
                        style={{ transition: 'stroke-dashoffset 80ms linear' }}
                      />
                    </svg>

                    <motion.div
                      animate={
                        !shouldReduceMotion
                          ? { scale: [1, 1.022, 1] }
                          : { scale: 1 }
                      }
                      transition={{
                        duration: 2.8,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      }}
                      className="relative w-[78%] flex items-center justify-center"
                    >
                      {!logoError ? (
                        <img
                          src={LOGO_SRC}
                          alt="Misky Challay · Pasteler-IA Artesanal"
                          referrerPolicy="no-referrer"
                          onError={() => setLogoError(true)}
                          className="w-full h-auto max-h-[195px] object-contain mix-blend-multiply select-none pointer-events-none"
                        />
                      ) : (
                        <div className="py-8 px-4 text-center">
                          <p className="font-serif text-3xl font-semibold text-ink tracking-tight">
                            Misky Challay
                          </p>
                          <p className="mt-1 text-sm text-ink-muted">Pasteler-IA Artesanal</p>
                        </div>
                      )}
                    </motion.div>
                  </motion.div>
                )}

                {stage === 'ended' && (
                  <motion.div
                    key="ended-logo-stage"
                    initial={{ opacity: 0, scale: shouldReduceMotion ? 1 : 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    className="relative w-full max-w-[260px] flex items-center justify-center"
                  >
                    {!logoError ? (
                      <img
                        src={LOGO_SRC}
                        alt="Misky Challay · Pasteler-IA Artesanal"
                        referrerPolicy="no-referrer"
                        onError={() => setLogoError(true)}
                        className="w-full h-auto max-h-[138px] sm:max-h-[156px] object-contain mix-blend-multiply select-none pointer-events-none"
                      />
                    ) : (
                      <div className="py-6 px-4 text-center">
                        <p className="font-serif text-3xl font-semibold text-ink tracking-tight">
                          Misky Challay
                        </p>
                        <p className="mt-1 text-sm text-ink-muted">Pasteler-IA Artesanal</p>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Lower Thumb-Zone Interactive Area */}
            <div className="relative z-10 w-full flex flex-col items-center justify-end min-h-[124px]">
              <AnimatePresence mode="wait">
                {stage === 'idle' && (
                  <motion.div
                    key="idle-action"
                    initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: shouldReduceMotion ? 0 : -8 }}
                    transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                    className="flex flex-col items-center gap-3"
                  >
                    <div className="relative flex items-center justify-center">
                      {!shouldReduceMotion && (
                        <motion.span
                          aria-hidden="true"
                          animate={{ scale: [1, 1.24, 1], opacity: [0.45, 0, 0.45] }}
                          transition={{
                            duration: 2.6,
                            repeat: Infinity,
                            ease: 'easeInOut',
                          }}
                          className="absolute inset-0 rounded-full border border-white/60"
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartSequence();
                        }}
                        aria-label="Reproducir video"
                        className="group relative w-[68px] h-[68px] rounded-full bg-surface/95 backdrop-blur-md text-brand-800 flex items-center justify-center shadow-[0_14px_34px_-8px_rgba(0,0,0,0.45)] ring-1 ring-brand-200/70 hover:bg-brand-50 hover:text-brand-900 hover:scale-[1.02] active:scale-[0.95] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-4 focus-visible:ring-offset-brand-900"
                      >
                        <Play className="w-6 h-6 fill-brand-900 translate-x-0.5 transition-transform duration-200 group-hover:scale-105" />
                      </button>
                    </div>
                    <span className="text-xs font-medium text-white/90 tracking-wide drop-shadow-sm">
                      Toca para reproducir
                    </span>
                  </motion.div>
                )}

                {stage === 'loading' && (
                  <motion.div
                    key="loading-state"
                    initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: shouldReduceMotion ? 0 : -6 }}
                    transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                    className="w-full max-w-[230px] flex flex-col items-center gap-3"
                  >
                    {/* Minimalist smooth progress bar with subtle champagne shimmer */}
                    <div
                      role="progressbar"
                      aria-label="Cargando video"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={loadProgress}
                      className="relative w-full h-[2.5px] rounded-full bg-brand-100 overflow-hidden"
                    >
                      <div
                        className="relative h-full bg-gradient-to-r from-brand-600 via-brand-800 to-brand-900 rounded-full transition-transform duration-75 ease-linear origin-left overflow-hidden"
                        style={{
                          transform: `scaleX(${loadProgress / 100})`,
                        }}
                      >
                        {!shouldReduceMotion && (
                          <div className="absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-accent-100/80 to-transparent animate-shimmer" />
                        )}
                      </div>
                    </div>

                    <div className="w-full flex items-center justify-between text-xs text-ink-muted">
                      <span className="font-medium">{loadingMessage}</span>
                      <span className="tabular-nums font-medium text-ink-muted">
                        {loadProgress}%
                      </span>
                    </div>
                  </motion.div>
                )}

                {stage === 'ended' && (
                  <motion.div
                    key="ended-action"
                    initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: shouldReduceMotion ? 0 : -8 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className="w-full flex flex-col items-center gap-4"
                  >
                    {/* Enlarged, subtle & creative editorial celebration phrase */}
                    <motion.div
                      initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.5, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                      className="flex flex-col items-center text-center px-2"
                    >
                      <span className="font-serif italic text-[1.9rem] sm:text-[2.2rem] leading-[1.1] text-ink-muted tracking-tight">
                        Feliz cumpleaños,
                      </span>
                      <span className="mt-0.5 font-serif font-semibold text-[2.45rem] sm:text-[2.85rem] leading-[1.05] text-ink tracking-tight">
                        {recipient}
                      </span>
                      <span
                        aria-hidden="true"
                        className="mt-2.5 h-[1.5px] w-16 bg-gradient-to-r from-transparent via-accent-500/75 to-transparent"
                      />
                    </motion.div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleReplayDirect()}
                        className="min-h-[44px] px-5 py-2.5 rounded-full bg-brand-800 text-white text-sm font-medium inline-flex items-center gap-2 shadow-sm hover:bg-brand-900 active:scale-[0.97] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>Volver a ver</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleResetToLogo}
                        className="min-h-[44px] px-4 py-2.5 rounded-full text-sm font-medium text-ink-muted hover:text-ink hover:bg-brand-50 active:scale-[0.97] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
                      >
                        Inicio
                      </button>
                    </div>

                    {/* Minimalist URL Share Row: WhatsApp, Instagram, Facebook + Copy */}
                    <div className="w-full max-w-[290px] pt-3 border-t border-line flex flex-col items-center gap-2.5">
                      <span className="text-xs font-medium text-ink-muted">
                        Compartir video
                      </span>

                      <div className="flex items-center justify-center gap-3">
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(`${shareMessage} ${getShareUrl()}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Compartir por WhatsApp"
                          title="WhatsApp"
                          className="min-w-[46px] min-h-[46px] rounded-full border border-line bg-surface text-ink-muted flex items-center justify-center hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="w-[20px] h-[20px] fill-current"
                            aria-hidden="true"
                          >
                            <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2m5.78 14.12c-.24.68-1.42 1.3-1.95 1.38-.5.07-1.13.1-1.82-.12-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.93-4.37-.15-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.15.12.32.02.51-.1.19-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.29.76 1.26 1.64 2.04 1.13 1.01 2.08 1.32 2.38 1.47.29.15.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.15.27.1 1.69.8 1.98.94.29.15.48.22.55.34.07.12.07.7-.17 1.38Z" />
                          </svg>
                        </a>

                        <button
                          type="button"
                          onClick={() => void handleInstagramShare()}
                          aria-label="Compartir en Instagram"
                          title="Instagram"
                          className="min-w-[46px] min-h-[46px] rounded-full border border-line bg-surface text-ink-muted flex items-center justify-center hover:border-tertiary-300 hover:bg-tertiary-50 hover:text-tertiary-700 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="w-[19px] h-[19px] stroke-current fill-none"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
                            <circle cx="12" cy="12" r="4.2" />
                            <circle cx="17.5" cy="6.5" r="1" className="fill-current stroke-none" />
                          </svg>
                        </button>

                        <a
                          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(getShareUrl())}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Compartir en Facebook"
                          title="Facebook"
                          className="min-w-[46px] min-h-[46px] rounded-full border border-line bg-surface text-ink-muted flex items-center justify-center hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="w-[19px] h-[19px] fill-current"
                            aria-hidden="true"
                          >
                            <path d="M13.5 21.5v-8h2.7l.4-3.1h-3.1V8.4c0-.9.25-1.5 1.54-1.5h1.65V4.12c-.28-.04-1.26-.12-2.4-.12-2.37 0-4 1.45-4 4.1v2.3H7.6v3.1h2.69v8h3.21Z" />
                          </svg>
                        </a>

                        <button
                          type="button"
                          onClick={() => void handleCopyLink()}
                          aria-label="Copiar enlace del video"
                          title="Copiar enlace"
                          className="min-w-[46px] min-h-[46px] rounded-full border border-line bg-surface text-ink-muted flex items-center justify-center hover:border-line hover:bg-brand-50 hover:text-ink active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
                        >
                          {shareFeedback === 'copied' ? (
                            <Check className="w-[18px] h-[18px] text-brand-600" />
                          ) : (
                            <Link2 className="w-[18px] h-[18px]" />
                          )}
                        </button>
                      </div>

                      <AnimatePresence mode="wait">
                        {shareFeedback === 'copied' && (
                          <motion.p
                            key="copied-msg"
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            className="text-xs font-medium text-brand-700 text-center"
                          >
                            Enlace copiado al portapapeles
                          </motion.p>
                        )}

                        {shareFeedback === 'instagram' && (
                          <motion.div
                            key="ig-msg"
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            className="flex flex-col items-center gap-1 text-center"
                          >
                            <p className="text-xs text-ink-muted">
                              Enlace copiado para pegarlo en Instagram
                            </p>
                            <a
                              href="https://www.instagram.com/"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-medium text-tertiary-700 underline underline-offset-4 hover:text-tertiary-800"
                            >
                              Abrir Instagram
                            </a>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {videoError && (
                <p className="mt-3 text-xs text-red-600 text-center">
                  No pudimos cargar el video. Intenta tocar nuevamente.
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
