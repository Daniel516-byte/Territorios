import { useEffect, useState } from 'react';
import logo from '../assets/logo.png';

interface LoadingOverlayProps {
  progress: number;
  statusText: string;
  onFinish?: () => void;
}

export default function LoadingOverlay({ progress, statusText, onFinish }: LoadingOverlayProps) {
  const [fadingOut, setFadingOut] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const staticEl = document.getElementById('app-preloader');
    if (staticEl) {
      staticEl.style.opacity = '0';
      setTimeout(() => staticEl.remove(), 200);
    }

    const maxTimer = setTimeout(() => {
      triggerFadeOut();
    }, 3600);

    return () => clearTimeout(maxTimer);
  }, []);

  useEffect(() => {
    if (progress >= 100 && !fadingOut) {
      const timer = setTimeout(() => {
        triggerFadeOut();
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [progress, fadingOut]);

  function triggerFadeOut() {
    if (fadingOut || hidden) return;
    setFadingOut(true);
    setTimeout(() => {
      setHidden(true);
      onFinish?.();
    }, 220);
  }

  if (hidden) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: '#000000',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        color: '#FFFFFF',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif',
        opacity: fadingOut ? 0 : 1,
        transform: fadingOut ? 'scale(1.005)' : 'scale(1)',
        pointerEvents: fadingOut ? 'none' : 'all',
        transition: 'opacity 0.18s ease, transform 0.18s ease',
        willChange: 'opacity, transform',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 340,
          background: '#18181B',
          border: '1px solid #3F3F46',
          borderRadius: 20,
          padding: '32px 28px',
          boxShadow: 'none',
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <img
          src={logo}
          alt="Mesa de los Santos"
          style={{
            width: 80,
            height: 80,
            objectFit: 'contain',
            marginBottom: 20,
            animation: 'logo-pulse 2.4s ease-in-out infinite',
          }}
        />

        <h1 style={{ fontSize: 20, fontWeight: 900, letterSpacing: '-0.4px', marginBottom: 4, color: '#FFFFFF' }}>
          Mesa de los Santos
        </h1>
        <p style={{ fontSize: 12, fontWeight: 600, color: '#A1A1AA', marginBottom: 24 }}>
          Piedecuesta • Santander
        </p>

        <div style={{ width: '100%', marginBottom: 12 }}>
          <div
            style={{
              width: '100%',
              height: 6,
              background: '#27272A',
              border: '1px solid #3F3F46',
              borderRadius: 0,
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                background: '#FFFFFF',
                borderRadius: 0,
                transformOrigin: 'left',
                transform: `scaleX(${Math.max(progress, 5) / 100})`,
                transition: 'transform 0.18s ease',
                willChange: 'transform',
              }}
            />
          </div>
        </div>

        <div
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11,
            fontWeight: 700,
            color: '#A1A1AA',
          }}
        >
          <span style={{ color: '#D4D4D8' }}>{statusText || 'Cargando recursos...'}</span>
          <span style={{ color: '#FFFFFF', fontWeight: 900 }}>{Math.min(progress, 100)}%</span>
        </div>
      </div>
    </div>
  );
}
