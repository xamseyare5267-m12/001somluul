import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

interface VideoPlayerProps {
  src: string;
  className?: string;
  controls?: boolean;
  autoPlay?: boolean;
  autoPlayOnView?: boolean;
  loop?: boolean;
  muted?: boolean;
  playsInline?: boolean;
  objectFit?: 'contain' | 'cover';
  preload?: 'none' | 'metadata' | 'auto';
  poster?: string;
  maxHeight?: string;
  onEnded?: () => void;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = React.memo(({
  src,
  className = '',
  controls = true,
  autoPlay = false,
  autoPlayOnView = false,
  loop = false,
  muted = false,
  playsInline = true,
  objectFit = 'contain',
  preload = 'metadata',
  poster,
  maxHeight = 'min(75vh, 720px)',
  onEnded
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previousVolumeRef = useRef(1);
  const [soundEnabled, setSoundEnabled] = useState(false);

  useEffect(() => {
    previousVolumeRef.current = 1;
    setSoundEnabled(false);
  }, [autoPlayOnView, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!autoPlayOnView || !video) return;

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          video.pause();
          continue;
        }

        video.play().catch((autoplayError: unknown) => {
          if (!video.muted) {
            video.muted = true;
            setSoundEnabled(false);
            video.play().catch((mutedAutoplayError: unknown) => {
              console.warn('[VideoPlayer] Muted autoplay failed', { autoplayError, mutedAutoplayError });
            });
            return;
          }
          console.warn('[VideoPlayer] Muted autoplay failed', autoplayError);
        });
      }
    }, { threshold: 0.65 });

    observer.observe(video);
    return () => observer.disconnect();
  }, [autoPlayOnView, src]);

  if (!src) return null;

  const video = (
    <video
      ref={videoRef}
      src={src}
      controls={controls}
      autoPlay={autoPlay}
      loop={loop}
      muted={autoPlayOnView ? !soundEnabled : muted}
      playsInline={playsInline}
      preload={preload}
      poster={poster}
      onEnded={onEnded}
      onVolumeChange={autoPlayOnView ? (event) => {
        const videoElement = event.currentTarget;
        const volumeChanged = videoElement.volume !== previousVolumeRef.current;
        previousVolumeRef.current = videoElement.volume;
        if (volumeChanged && videoElement.volume > 0) {
          videoElement.muted = false;
        }
        setSoundEnabled(!videoElement.muted && videoElement.volume > 0);
      } : undefined}
      onClick={autoPlayOnView ? () => {
        if (videoRef.current?.muted) turnSoundOn();
      } : undefined}
      style={{ objectFit, maxWidth: '100%', maxHeight }}
      className={className}
      controlsList="nodownload"
      onError={(e) => {
        // Retry once without cache-buster issues on flaky CDNs
        const el = e.currentTarget;
        if (el && src && !el.dataset.retried) {
          el.dataset.retried = '1';
          const sep = src.includes('?') ? '&' : '?';
          el.src = `${src}${sep}t=${Date.now()}`;
        }
      }}
    />
  );

  const turnSoundOn = () => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    videoElement.volume = 1;
    videoElement.muted = false;
    setSoundEnabled(true);
    videoElement.play().catch((error: unknown) => {
      console.warn('[VideoPlayer] Playback did not start after sound was enabled', error);
    });
  };

  const toggleSound = () => {
    const videoElement = videoRef.current;
    if (!videoElement) return;
    if (videoElement.muted) {
      turnSoundOn();
      return;
    }
    videoElement.muted = true;
    setSoundEnabled(false);
  };

  if (!autoPlayOnView) return video;

  return (
    <div className="relative w-full max-w-full">
      {video}
      <button
        type="button"
        onClick={toggleSound}
        aria-label={soundEnabled ? 'Codka dami / Turn sound off' : 'Codka daar / Turn sound on'}
        aria-pressed={soundEnabled}
        title={soundEnabled ? 'Codka dami / Turn sound off' : 'Codka daar / Turn sound on'}
        className="absolute top-3 right-3 z-20 flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-2 text-xs font-semibold text-white shadow backdrop-blur-sm"
      >
        {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
        <span>{soundEnabled ? 'Codka dami / Sound off' : 'Codka daar / Sound on'}</span>
      </button>
    </div>
  );
});

VideoPlayer.displayName = 'VideoPlayer';
