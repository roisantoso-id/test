import React, { useState, useRef, useCallback, useEffect } from 'react';
import { CheckCircleFilled, ReloadOutlined } from '@ant-design/icons';

interface SliderCaptchaProps {
  onSuccess: () => void;
  onReset?: () => void;
  resetKey?: number; // change this to force reset from parent
}

const TRACK_W = 310;
const TRACK_H = 40;
const THUMB_W = 46;
const TOLERANCE = 4; // px tolerance for target position

const SliderCaptcha: React.FC<SliderCaptchaProps> = ({ onSuccess, onReset, resetKey }) => {
  const [target, setTarget] = useState(0);
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [verified, setVerified] = useState(false);
  const [failed, setFailed] = useState(false);
  const startX = useRef(0);
  const trackRef = useRef<HTMLDivElement>(null);

  const generateTarget = useCallback(() => {
    // Random target position between 40% and 85% of track
    return Math.floor(TRACK_W * (0.4 + Math.random() * 0.45));
  }, []);

  useEffect(() => {
    setTarget(generateTarget());
  }, [generateTarget]);

  // External reset trigger
  useEffect(() => {
    if (resetKey !== undefined && resetKey > 0) {
      setOffsetX(0);
      setVerified(false);
      setFailed(false);
      setTarget(generateTarget());
    }
  }, [resetKey]);

  const reset = () => {
    setOffsetX(0);
    setVerified(false);
    setFailed(false);
    setTarget(generateTarget());
    onReset?.();
  };

  const handleStart = (clientX: number) => {
    if (verified) return;
    setDragging(true);
    setFailed(false);
    startX.current = clientX;
  };

  const handleMove = (clientX: number) => {
    if (!dragging || verified) return;
    let dx = clientX - startX.current;
    dx = Math.max(0, Math.min(dx, TRACK_W - THUMB_W));
    setOffsetX(dx);
  };

  const handleEnd = () => {
    if (!dragging || verified) return;
    setDragging(false);
    // Check if thumb center is within tolerance of target center
    const thumbCenter = offsetX + THUMB_W / 2;
    if (Math.abs(thumbCenter - target) <= TOLERANCE + THUMB_W / 2) {
      setVerified(true);
      onSuccess();
    } else {
      setFailed(true);
      setTimeout(() => { setOffsetX(0); setFailed(false); }, 400);
    }
  };

  // Mouse events
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX);
    const onMouseUp = () => handleEnd();
    if (dragging) {
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [dragging, offsetX, verified]);

  // Touch events
  const onTouchStart = (e: React.TouchEvent) => handleStart(e.touches[0].clientX);
  const onTouchMove = (e: React.TouchEvent) => handleMove(e.touches[0].clientX);
  const onTouchEnd = () => handleEnd();

  const trackBg = verified
    ? 'linear-gradient(90deg, #52c41a22 0%, #52c41a33 100%)'
    : failed
    ? 'linear-gradient(90deg, #ff4d4f22 0%, #ff4d4f33 100%)'
    : '#f0f2f5';

  const fillW = offsetX + THUMB_W / 2;

  return (
    <div style={{ marginBottom: 16, userSelect: 'none' }}>
      {/* Track */}
      <div
        ref={trackRef}
        style={{
          position: 'relative',
          width: TRACK_W,
          height: TRACK_H,
          borderRadius: TRACK_H / 2,
          background: trackBg,
          border: `1px solid ${verified ? '#52c41a' : failed ? '#ff4d4f' : '#d9d9d9'}`,
          overflow: 'hidden',
          transition: 'border-color 0.3s, background 0.3s',
        }}
      >
        {/* Target indicator line */}
        {!verified && (
          <div style={{
            position: 'absolute',
            left: target - 1,
            top: 6,
            width: 2,
            height: TRACK_H - 12,
            background: 'rgba(0,82,217,0.2)',
            borderRadius: 1,
          }} />
        )}

        {/* Fill bar */}
        <div style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: fillW,
          height: '100%',
          borderRadius: `${TRACK_H / 2}px 0 0 ${TRACK_H / 2}px`,
          background: verified
            ? 'linear-gradient(90deg, #52c41a, #73d13d)'
            : 'linear-gradient(90deg, #0052D9, #3385ff)',
          opacity: verified ? 0.85 : 0.15,
          transition: dragging ? 'none' : 'width 0.3s, opacity 0.3s',
        }} />

        {/* Hint text */}
        <div style={{
          position: 'absolute',
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 13,
          color: verified ? '#52c41a' : '#bbb',
          fontWeight: verified ? 600 : 400,
          letterSpacing: 1,
          pointerEvents: 'none',
          transition: 'color 0.3s',
        }}>
          {verified ? (
            <><CheckCircleFilled style={{ marginRight: 6 }} /> 验证通过</>
          ) : (
            '向右拖动滑块验证'
          )}
        </div>

        {/* Thumb */}
        <div
          onMouseDown={(e) => handleStart(e.clientX)}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          style={{
            position: 'absolute',
            left: offsetX,
            top: 0,
            width: THUMB_W,
            height: TRACK_H,
            borderRadius: TRACK_H / 2,
            background: verified ? '#52c41a' : '#fff',
            border: `1px solid ${verified ? '#52c41a' : failed ? '#ff4d4f' : '#d9d9d9'}`,
            boxShadow: dragging ? '0 2px 8px rgba(0,0,0,0.18)' : '0 1px 4px rgba(0,0,0,0.1)',
            cursor: verified ? 'default' : 'grab',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: dragging ? 'none' : 'left 0.3s, background 0.3s, border-color 0.3s',
            zIndex: 2,
          }}
        >
          {verified ? (
            <CheckCircleFilled style={{ color: '#fff', fontSize: 18 }} />
          ) : (
            <svg width="18" height="14" viewBox="0 0 18 14" fill="none">
              <path d="M11 1l6 6-6 6M1 1l6 6-6 6" stroke={failed ? '#ff4d4f' : '#999'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          )}
        </div>
      </div>

      {/* Reset button */}
      {!verified && (
        <div style={{ textAlign: 'right', marginTop: 4 }}>
          <a onClick={reset} style={{ fontSize: 12, color: '#999' }}>
            <ReloadOutlined style={{ marginRight: 3 }} />换一个
          </a>
        </div>
      )}
    </div>
  );
};

export default SliderCaptcha;
