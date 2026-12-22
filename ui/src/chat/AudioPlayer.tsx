import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Spinner } from '../Spinner.tsx';
import { Range } from '../controls.tsx';

const barCount = 40;
const speeds = [1, 1.5, 2] as const;
let playing: HTMLAudioElement | null = null;

type Wave = { peaks: number[]; seconds: number };

const mostWaves = 200;
const waves = new Map<string, Promise<Wave>>();
const flat: number[] = Array.from({ length: barCount }, () => 0.15);
const seekStep = 5;

function waveOf(src: string): Promise<Wave> {
  const known = waves.get(src);
  if (known !== undefined) return known;
  const made = readWave(src);
  waves.set(src, made);
  made.catch(() => waves.delete(src));
  const oldest = waves.keys().next().value;
  if (waves.size > mostWaves && oldest !== undefined) waves.delete(oldest);
  return made;
}

async function readWave(src: string): Promise<Wave> {
  const data = await (await fetch(src)).arrayBuffer();
  const context = new OfflineAudioContext(1, 1, 44100);
  const audio = await context.decodeAudioData(data);
  const channel = audio.getChannelData(0);
  const size = Math.max(1, Math.floor(channel.length / barCount));
  const peaks = Array.from({ length: barCount }, (_, bar) => {
    let peak = 0;
    for (let at = bar * size; at < Math.min(channel.length, (bar + 1) * size); at++) peak = Math.max(peak, Math.abs(channel[at] ?? 0));
    return peak;
  });
  const top = Math.max(...peaks, 0.0001);
  return { peaks: peaks.map((peak) => peak / top), seconds: audio.duration };
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function AudioPlayer({ src, name, full, named = false }: { src: string; name: string; full: boolean; named?: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [peaks, setPeaks] = useState<number[]>(flat);
  const [length, setLength] = useState<number | null>(null);
  const [at, setAt] = useState(0);
  const [on, setOn] = useState(false);
  const [speed, setSpeed] = useState<(typeof speeds)[number]>(1);
  const [volume, setVolume] = useState(1);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    let live = true;
    void waveOf(src).then(
      (wave) => {
        if (!live) return;
        setPeaks(wave.peaks);
        setLength((known) => known ?? wave.seconds);
      },
      () => {},
    );
    return () => {
      live = false;
      if (playing === audio.current) playing = null;
    };
  }, [src]);

  function toggle(): void {
    const element = audio.current;
    if (element === null) return;
    if (!element.paused) {
      element.pause();
      return;
    }
    if (playing !== null && playing !== element) playing.pause();
    playing = element;
    element.playbackRate = speed;
    void element.play().catch(() => {});
  }

  function seekTo(seconds: number): void {
    const element = audio.current;
    if (element === null || length === null || !full) return;
    element.currentTime = Math.min(Math.max(seconds, 0), length);
    setAt(element.currentTime);
  }

  function seek(event: PointerEvent<HTMLElement>): void {
    const box = event.currentTarget.getBoundingClientRect();
    if (length !== null) seekTo(((event.clientX - box.left) / box.width) * length);
  }

  function startSeek(event: PointerEvent<HTMLElement>): void {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    seek(event);
  }

  function keySeek(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    seekTo(at + (event.key === 'ArrowLeft' ? -seekStep : seekStep));
  }

  const done = length === null || length === 0 ? 0 : Math.min(1, at / length);
  return (
    <span data-testid="audio-player" title={name} className="flex items-center gap-2 rounded-[3px] border border-line2 bg-raised px-2 py-1 font-mono text-[11.5px] text-muted">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onLoadedMetadata={(event) => Number.isFinite(event.currentTarget.duration) && setLength(event.currentTarget.duration)}
        onError={() => setBroken(true)}
        onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onEnded={() => {
          setOn(false);
          setSpeed(1);
        }}
      />
      {named && <span className="max-w-40 truncate text-text">{name}</span>}
      <button type="button" aria-label={on ? 'Pause' : 'Play'} disabled={broken} onMouseDown={(event) => event.preventDefault()} onClick={toggle} className="flex size-5 items-center justify-center rounded-[2px] text-text hover:bg-hover disabled:text-faint">
        {on ? '❚❚' : '▶'}
      </button>
      <span data-testid="waveform" role={full ? 'slider' : undefined} aria-label={full ? 'Seek' : undefined} aria-valuemin={full ? 0 : undefined} aria-valuemax={full ? 100 : undefined} aria-valuenow={full ? Math.round(done * 100) : undefined} aria-valuetext={full ? clock(at) : undefined} {...(full ? { tabIndex: 0, onPointerDown: startSeek, onPointerMove: (event: PointerEvent<HTMLElement>) => event.currentTarget.hasPointerCapture(event.pointerId) && seek(event), onKeyDown: keySeek } : {})} className={`flex h-5 items-center gap-px ${full ? 'cursor-pointer touch-none' : ''}`}>
        {peaks.map((peak, index) => (
          <span key={index} className={`w-[2px] rounded-[1px] ${index / peaks.length < done ? 'bg-acc' : 'bg-faint'}`} style={{ height: `${Math.max(12, Math.round(peak * 100))}%` }} />
        ))}
      </span>
      {broken ? (
        <span data-testid="audio-length" role="alert" className="text-red">
          The audio did not load.
        </span>
      ) : length === null ? (
        <span data-testid="audio-length" role="status" title="Reading the audio" className="flex items-center gap-1.5">
          <Spinner className="size-3" />
          –:––
        </span>
      ) : (
        <span data-testid="audio-length">{clock(full && at > 0 ? at : length)}</span>
      )}
      {full && !broken && (
        <>
          <button
            type="button"
            aria-label="Speed"
            onClick={() => {
              const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length] ?? 1;
              setSpeed(next);
              if (audio.current !== null) audio.current.playbackRate = next;
            }}
            className="rounded-[2px] px-1 text-text hover:bg-hover"
          >
            {speed}x
          </button>
          <Range
            label="Volume"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(next) => {
              setVolume(next);
              if (audio.current !== null) audio.current.volume = next;
            }}
            className="w-16"
          />
        </>
      )}
    </span>
  );
}
