import { Canvas, useFrame } from "@react-three/fiber";
import { Line, Sparkles, Stars } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

type Phase = "ready" | "running" | "boost" | "finish" | "result";

type Shard = {
  id: string;
  distance: number;
  x: number;
  y: number;
  value: number;
};

type Gate = {
  id: string;
  distance: number;
  x: number;
  y: number;
  radius: number;
};

type Hazard = {
  id: string;
  distance: number;
  x: number;
  y: number;
  scale: number;
  spin: number;
};

type Course = {
  shards: Shard[];
  gates: Gate[];
  hazards: Hazard[];
};

type Telemetry = {
  score: number;
  combo: number;
  bestCombo: number;
  boost: number;
  magnet: number;
  shield: number;
  distance: number;
  collected: number;
  gates: number;
  hits: number;
  nearMisses: number;
};

type Mission = {
  title: string;
  detail: string;
  progress: number;
};

type ShardRuntime = {
  x: number;
  y: number;
  burst: number;
};

type GateRuntime = {
  pulse: number;
  miss: number;
};

type HazardRuntime = {
  near: number;
};

const COURSE_LENGTH = 980;
const BASE_SPEED = 17.5;
const BOOST_SPEED = 30;
const FIELD_X = 3.1;
const FIELD_Y = 2.05;
const RING_MAGNET_DURATION = 0.5;

const initialTelemetry: Telemetry = {
  score: 0,
  combo: 0,
  bestCombo: 0,
  boost: 0,
  magnet: 0,
  shield: 100,
  distance: 0,
  collected: 0,
  gates: 0,
  hits: 0,
  nearMisses: 0,
};

type AudioCue = "start" | "shard" | "ring" | "near" | "damage" | "boost" | "finish";

type GameAudioState = {
  context: AudioContext;
  master: GainNode;
  music: GainNode;
  effects: GainNode;
  noise: AudioBuffer;
  timer: number;
  nextStepTime: number;
  step: number;
  drive: number;
};

function useGameAudio(enabled: boolean, musicVolume: number, effectsVolume: number, drive: number) {
  const audioRef = useRef<GameAudioState | null>(null);
  const enabledRef = useRef(enabled);
  const musicVolumeRef = useRef(musicVolume);
  const effectsVolumeRef = useRef(effectsVolume);
  const driveRef = useRef(drive);

  useEffect(() => {
    enabledRef.current = enabled;
    const state = audioRef.current;
    if (!state) return;
    const now = state.context.currentTime;
    state.master.gain.cancelScheduledValues(now);
    state.master.gain.setTargetAtTime(enabled ? 1.22 : 0.0001, now, 0.04);
  }, [enabled]);

  useEffect(() => {
    musicVolumeRef.current = musicVolume;
    const state = audioRef.current;
    if (!state) return;
    state.music.gain.setTargetAtTime(0.4 * musicVolume, state.context.currentTime, 0.05);
  }, [musicVolume]);

  useEffect(() => {
    effectsVolumeRef.current = effectsVolume;
    const state = audioRef.current;
    if (!state) return;
    state.effects.gain.setTargetAtTime(0.56 * effectsVolume, state.context.currentTime, 0.035);
  }, [effectsVolume]);

  useEffect(() => {
    driveRef.current = drive;
    const state = audioRef.current;
    if (!state) return;
    state.drive = drive;
  }, [drive]);

  useEffect(() => {
    return () => {
      const state = audioRef.current;
      if (!state) return;
      window.clearInterval(state.timer);
      void state.context.close();
      audioRef.current = null;
    };
  }, []);

  const ensureAudio = useCallback(() => {
    if (typeof window === "undefined") return null;
    if (audioRef.current) return audioRef.current;

    const AudioContextClass =
      window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;

    const context = new AudioContextClass();
    const master = context.createGain();
    const music = context.createGain();
    const effects = context.createGain();
    master.gain.value = enabledRef.current ? 1.22 : 0.0001;
    music.gain.value = 0.4 * musicVolumeRef.current;
    effects.gain.value = 0.56 * effectsVolumeRef.current;
    music.connect(master);
    effects.connect(master);
    master.connect(context.destination);

    const state: GameAudioState = {
      context,
      master,
      music,
      effects,
      noise: createNoiseBuffer(context),
      timer: 0,
      nextStepTime: context.currentTime + 0.05,
      step: 0,
      drive: driveRef.current,
    };
    state.timer = window.setInterval(() => {
      try {
        scheduleMusic(state);
      } catch {
        state.step = (state.step + 1) % 256;
        state.nextStepTime = state.context.currentTime + 0.08;
      }
    }, 70);
    audioRef.current = state;
    return state;
  }, []);

  const start = useCallback(() => {
    if (!enabledRef.current) return;
    const state = ensureAudio();
    if (!state) return;
    if (state.context.state === "suspended") void state.context.resume();
  }, [ensureAudio]);

  const reset = useCallback(() => {
    const state = audioRef.current;
    if (!state) return;
    const now = state.context.currentTime;
    state.step = 0;
    state.nextStepTime = now + 0.05;
    state.drive = driveRef.current;
    state.music.gain.cancelScheduledValues(now);
    state.music.gain.setValueAtTime(0.0001, now);
    state.music.gain.linearRampToValueAtTime(0.4 * musicVolumeRef.current, now + 0.12);
  }, []);

  const play = useCallback(
    (cue: AudioCue) => {
      if (!enabledRef.current) return;
      const state = ensureAudio();
      if (!state) return;
      if (state.context.state === "suspended") void state.context.resume();

      const now = state.context.currentTime;
      if (cue === "start") {
        playTone(state, 587.33, now, 0.08, "triangle", 0.11);
        playTone(state, 880, now + 0.08, 0.11, "triangle", 0.12);
      }
      if (cue === "shard") {
        playTone(state, 1174.66, now, 0.045, "sine", 0.055);
        playTone(state, 1567.98, now + 0.026, 0.05, "sine", 0.04);
      }
      if (cue === "ring") {
        playTone(state, 523.25, now, 0.09, "triangle", 0.1);
        playTone(state, 783.99, now + 0.045, 0.12, "triangle", 0.11);
        playTone(state, 1174.66, now + 0.09, 0.16, "triangle", 0.1);
        playSweep(state, 520, 1780, now, 0.22, "sine", 0.08);
      }
      if (cue === "near") {
        playSweep(state, 920, 1320, now, 0.08, "triangle", 0.06);
        playNoise(state, now, 0.07, 2600, 0.08);
      }
      if (cue === "damage") {
        playSweep(state, 180, 66, now, 0.22, "sawtooth", 0.15);
        playNoise(state, now, 0.16, 520, 0.16);
      }
      if (cue === "boost") {
        playSweep(state, 330, 990, now, 0.28, "sawtooth", 0.1);
        playTone(state, 1318.51, now + 0.16, 0.12, "triangle", 0.08);
      }
      if (cue === "finish") {
        [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
          playTone(state, frequency, now + index * 0.08, 0.42, "triangle", 0.09);
        });
      }
    },
    [ensureAudio],
  );

  return useMemo(() => ({ play, reset, start }), [play, reset, start]);
}

function createNoiseBuffer(context: AudioContext) {
  const buffer = context.createBuffer(1, context.sampleRate * 0.45, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = Math.random() * 2 - 1;
  }
  return buffer;
}

function scheduleMusic(state: GameAudioState) {
  const { context } = state;
  if (state.nextStepTime < context.currentTime - 0.06) {
    state.nextStepTime = context.currentTime + 0.035;
  }
  const lookAhead = context.currentTime + 0.35;
  const sixteenth = 60 / 152 / 4;
  const roots = [261.63, 392, 440, 349.23, 261.63, 329.63, 440, 392, 349.23, 392, 440, 523.25, 587.33, 523.25, 440, 392];
  const chords = roots.map((root, index) => {
    const minor = index === 2 || index === 6 || index === 10 || index === 14;
    return [root, root * (minor ? 1.189 : 1.26), root * 1.5, root * 2];
  });
  const leadPhrase = [
    1046.5,
    1174.66,
    1318.51,
    1174.66,
    1567.98,
    1318.51,
    1174.66,
    987.77,
    987.77,
    1046.5,
    1174.66,
    1318.51,
    1174.66,
    1567.98,
    1760,
    1567.98,
    1318.51,
    1567.98,
    1760,
    1567.98,
    1975.53,
    1760,
    1567.98,
    1318.51,
    1174.66,
    1318.51,
    1567.98,
    1318.51,
    1760,
    1567.98,
    1318.51,
    1174.66,
  ];
  const counterPhrase = [659.25, 783.99, 880, 783.99, 739.99, 880, 987.77, 880];

  while (state.nextStepTime < lookAhead) {
    const step = state.step;
    const time = state.nextStepTime;
    const songStep = step % 256;
    const bar = Math.floor(songStep / 16);
    const beat = songStep % 16;
    const sectionEnergy = bar < 4 ? 0.48 : bar < 8 ? 0.66 : bar < 12 ? 0.84 : 1;
    const energy = Math.max(sectionEnergy, state.drive);
    const chord = chords[bar];
    const root = roots[bar];

    scheduleDrums(state, time, beat, bar, energy);

    if (beat === 0) playPad(state, chord, time, 1.25, 0.018 + energy * 0.01);
    if (beat % 4 === 0) playTone(state, chord[(beat / 4) % chord.length], time, 0.12, "triangle", 0.04 + energy * 0.02, state.music);
    if (bar >= 8 && beat % 4 === 2) {
      const arpIndex = (Math.floor(beat / 4) + 2) % chord.length;
      playTone(state, chord[arpIndex] * 2, time, 0.08, "sine", 0.026 + energy * 0.012, state.music);
    }

    scheduleBass(state, root, time, beat, energy);

    const leadIndex = (bar * 4 + Math.floor(beat / 2)) % leadPhrase.length;
    const leadNote = leadPhrase[leadIndex] * (bar >= 12 && beat % 8 === 6 ? 1.5 : 1);
    if (beat % 2 === 0) {
      playLead(state, leadNote, time, bar >= 12 ? 0.17 : 0.13, 0.036 + energy * 0.026);
    }
    if (bar >= 4 && beat % 4 === 3) {
      playLead(state, counterPhrase[(bar + beat) % counterPhrase.length] * (bar >= 12 ? 2 : 1), time, 0.08, 0.018 + energy * 0.012);
    }
    if (bar === 15 && beat >= 12 && beat % 2 === 0) {
      playSweep(state, 880 + beat * 44, 1760 + beat * 88, time, 0.12, "triangle", 0.04 + energy * 0.018, state.music);
    }

    state.step += 1;
    state.nextStepTime += sixteenth;
  }
}

function playTone(
  state: GameAudioState,
  frequency: number,
  start: number,
  duration: number,
  type: OscillatorType,
  volume: number,
  destination = state.effects,
) {
  const oscillator = state.context.createOscillator();
  const gain = state.context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

function playSweep(
  state: GameAudioState,
  from: number,
  to: number,
  start: number,
  duration: number,
  type: OscillatorType,
  volume: number,
  destination = state.effects,
) {
  const oscillator = state.context.createOscillator();
  const gain = state.context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

function playNoise(
  state: GameAudioState,
  start: number,
  duration: number,
  frequency: number,
  volume: number,
  destination = state.effects,
) {
  const source = state.context.createBufferSource();
  const filter = state.context.createBiquadFilter();
  const gain = state.context.createGain();
  source.buffer = state.noise;
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(frequency, start);
  filter.Q.value = 1.2;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  source.start(start);
  source.stop(start + duration + 0.02);
}

function playBass(state: GameAudioState, frequency: number, start: number, duration: number, volume: number) {
  const oscillator = state.context.createOscillator();
  const gain = state.context.createGain();
  const filter = state.context.createBiquadFilter();
  oscillator.type = "sawtooth";
  oscillator.frequency.setValueAtTime(frequency, start);
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(680, start);
  filter.Q.value = 1.4;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(filter);
  filter.connect(gain);
  gain.connect(state.music);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.04);
}

function scheduleDrums(state: GameAudioState, time: number, beat: number, bar: number, energy: number) {
  if (beat === 0 || beat === 8 || (energy > 0.72 && (beat === 6 || beat === 14))) {
    playKick(state, time, 0.076 + energy * 0.024);
  }
  if (beat === 4 || beat === 12) {
    playSnare(state, time, 0.062 + energy * 0.034);
  }
  if (beat % 2 === 0) {
    playHat(state, time, 0.016 + energy * 0.012, beat % 4 === 0 ? 7200 : 9200);
  }
  if (bar >= 8 && beat % 2 === 1) {
    playHat(state, time, 0.012 + energy * 0.008, 10600);
  }
}

function scheduleBass(state: GameAudioState, root: number, time: number, beat: number, energy: number) {
  const bassPattern = [1, 0.5, 1.5, 1, 2, 1, 1.5, 0.75, 1, 0.5, 1.5, 2, 1, 1.5, 2, 0.75];
  const shouldPlay = beat % 2 === 0 || beat === 7 || beat === 15 || (energy > 0.82 && beat % 4 === 3);
  if (!shouldPlay) return;
  const ratio = bassPattern[beat] || 1;
  playBass(state, (root / 2) * ratio, time, beat % 4 === 0 ? 0.22 : 0.13, 0.084 + energy * 0.044);
}

function playLead(state: GameAudioState, frequency: number, start: number, duration: number, volume: number) {
  const oscillator = state.context.createOscillator();
  const gain = state.context.createGain();
  const filter = state.context.createBiquadFilter();
  oscillator.type = "square";
  oscillator.frequency.setValueAtTime(frequency, start);
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(2400, start);
  filter.Q.value = 0.85;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(filter);
  filter.connect(gain);
  gain.connect(state.music);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.04);
}

function playPad(state: GameAudioState, chord: number[], start: number, duration: number, volume: number) {
  chord.slice(0, 3).forEach((frequency, index) => {
    const oscillator = state.context.createOscillator();
    const gain = state.context.createGain();
    const filter = state.context.createBiquadFilter();
    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(frequency / 2, start);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1400 + index * 180, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(state.music);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  });
}

function playHat(state: GameAudioState, start: number, volume: number, frequency: number) {
  playNoise(state, start, 0.032, frequency, volume, state.music);
}

function playSnare(state: GameAudioState, start: number, volume: number) {
  playNoise(state, start, 0.09, 1800, volume, state.music);
  playTone(state, 220, start, 0.055, "triangle", volume * 0.5, state.music);
}

function playKick(state: GameAudioState, start: number, volume = 0.055) {
  const oscillator = state.context.createOscillator();
  const gain = state.context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(105, start);
  oscillator.frequency.exponentialRampToValueAtTime(48, start + 0.12);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
  oscillator.connect(gain);
  gain.connect(state.music);
  oscillator.start(start);
  oscillator.stop(start + 0.17);
}

function App() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [telemetry, setTelemetry] = useState<Telemetry>(initialTelemetry);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [musicVolume, setMusicVolume] = useState(0.82);
  const [effectsVolume, setEffectsVolume] = useState(0.88);
  const [runId, setRunId] = useState(0);
  const targetRef = useRef(new THREE.Vector2(0, -0.1));
  const draggingRef = useRef(false);
  const audioDrive =
    phase === "boost" ? 1 : phase === "running" ? THREE.MathUtils.clamp((telemetry.distance / COURSE_LENGTH - 0.68) / 0.32, 0, 1) : 0;
  const gameAudio = useGameAudio(audioEnabled, musicVolume, effectsVolume, audioDrive);

  const startRun = useCallback(() => {
    gameAudio.reset();
    gameAudio.start();
    gameAudio.play("start");
    targetRef.current.set(0, -0.1);
    setTelemetry(initialTelemetry);
    setRunId((value) => value + 1);
    setPhase("running");
  }, [gameAudio]);

  const finishRun = useCallback(() => {
    gameAudio.play("finish");
    setPhase("finish");
  }, [gameAudio]);

  const toggleAudio = useCallback(() => {
    setAudioEnabled((value) => !value);
  }, []);

  useEffect(() => {
    if (!audioEnabled) return;
    if (phase !== "running" && phase !== "boost") return;
    gameAudio.start();
  }, [audioEnabled, gameAudio, phase]);

  useEffect(() => {
    if (phase !== "finish") return;
    const timer = window.setTimeout(() => setPhase("result"), 1800);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const updateTargetFromPointer = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    const x = THREE.MathUtils.clamp((nx - 0.5) * FIELD_X * 2.15, -FIELD_X, FIELD_X);
    const y = THREE.MathUtils.clamp((0.52 - ny) * FIELD_Y * 2.25, -FIELD_Y, FIELD_Y);
    targetRef.current.set(x, y);
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateTargetFromPointer(event);
    if (phase === "ready" || phase === "result") startRun();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (!draggingRef.current) return;
    updateTargetFromPointer(event);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const progress = Math.min(100, Math.round((telemetry.distance / COURSE_LENGTH) * 100));
  const grade = calculateGrade(telemetry);
  const mission = getCurrentMission(phase, telemetry);
  const resultHighlights = getResultHighlights(telemetry);
  const resultStats = [
    ["スコア", telemetry.score.toLocaleString()],
    ["星屑", telemetry.collected.toString()],
    ["リング", telemetry.gates.toString()],
    ["ニアミス", telemetry.nearMisses.toString()],
    ["最高連鎖", telemetry.bestCombo.toString()],
    ["被弾", telemetry.hits.toString()],
  ];

  return (
    <main
      className={`app-shell phase-${phase}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <section className="scene-layer" aria-label="星屑ドリフトの3Dゲーム画面">
        <Canvas camera={{ position: [0, 0.45, 8.2], fov: 58 }} dpr={[1, 1.7]} gl={{ antialias: true }}>
          <color attach="background" args={["#060813"]} />
          <fog attach="fog" args={["#070916", 14, 58]} />
          <GameScene
            key={runId}
            phase={phase}
            targetRef={targetRef}
            onTelemetry={setTelemetry}
            onPhaseChange={setPhase}
            onFinish={finishRun}
            onAudioCue={gameAudio.play}
          />
        </Canvas>
      </section>

      <header className="hud hud-top">
        <div className="brand">
          <span className="brand-orbit" aria-hidden="true" />
          <div>
            <p>3Dスピードラン</p>
            <h1>星屑ドリフト</h1>
          </div>
        </div>

        <div className="meter-panel" aria-live="polite">
          <div className="meter-head">
            <span>航行率</span>
            <strong>{progress}%</strong>
          </div>
          <div className="meter-track" aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="stat-row">
            <span>スコア <b>{telemetry.score.toLocaleString()}</b></span>
            <span>連鎖 <b>{telemetry.combo}</b></span>
            <span>評価 <b>{grade}</b></span>
          </div>
        </div>
      </header>

      <section className="hud hud-bottom">
        <div className="status-panel">
          <p className="status-title">{getPhaseTitle(phase)}</p>
          <p className="status-copy">{getPhaseCopy(phase, telemetry)}</p>
          {mission && (
            <div className="mission-strip" aria-label="現在のミッション">
              <span>現在の狙い</span>
              <strong>{mission.title}</strong>
              <small>{mission.detail}</small>
              <div className="mission-track" aria-hidden="true">
                <i style={{ width: `${mission.progress}%` }} />
              </div>
            </div>
          )}
          <div className="boost-line" aria-label={`ブースト ${Math.round(telemetry.boost)}%`}>
            <span style={{ width: `${Math.min(100, telemetry.boost)}%` }} />
          </div>
        </div>

        <div className="command-panel">
          <button className="primary-button" type="button" onPointerDown={(event) => event.stopPropagation()} onClick={startRun}>
            {phase === "ready" ? "スタート" : "リスタート"}
          </button>
          <button className="sound-button" type="button" onPointerDown={(event) => event.stopPropagation()} onClick={toggleAudio}>
            {audioEnabled ? "音 ON" : "音 OFF"}
          </button>
          <div
            className="volume-panel"
            onPointerDown={(event) => event.stopPropagation()}
            onPointerMove={(event) => event.stopPropagation()}
          >
            <label>
              <span>BGM</span>
              <input
                aria-label="BGM音量"
                type="range"
                min="0"
                max="100"
                value={Math.round(musicVolume * 100)}
                onChange={(event) => setMusicVolume(Number(event.currentTarget.value) / 100)}
              />
            </label>
            <label>
              <span>SE</span>
              <input
                aria-label="効果音音量"
                type="range"
                min="0"
                max="100"
                value={Math.round(effectsVolume * 100)}
                onChange={(event) => setEffectsVolume(Number(event.currentTarget.value) / 100)}
              />
            </label>
          </div>
          <div className="mini-stats">
            <span>星屑 {telemetry.collected}</span>
            <span>リング {telemetry.gates}</span>
            <span>シールド {Math.max(0, Math.round(telemetry.shield))}</span>
          </div>
        </div>
      </section>

      {(phase === "ready" || phase === "result") && (
        <section className="start-layer">
          <div className="start-panel">
            <p className="start-kicker">{phase === "result" ? "RUN COMPLETE" : "NEON COMET READY"}</p>
            <h2>{phase === "result" ? `評価 ${grade}` : "星屑を拾え"}</h2>
            {phase === "result" ? (
              <>
                <div className="result-grid" aria-label="航行結果の内訳">
                  {resultStats.map(([label, value]) => (
                    <div className="result-stat" key={label}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>
                <div className="result-focus" aria-label="今回のプレイ分析">
                  {resultHighlights.map((item) => (
                    <p key={item}>{item}</p>
                  ))}
                </div>
                <p className="result-tip">{getResultTip(telemetry)}</p>
              </>
            ) : (
              <p>ドラッグで光の機体を滑らせ、影の結晶を避けながら宇宙レーンを走り切ります。</p>
            )}
            <button className="primary-button large" type="button" onPointerDown={(event) => event.stopPropagation()} onClick={startRun}>
              {phase === "result" ? "もう一度走る" : "ドリフト開始"}
            </button>
          </div>
        </section>
      )}
    </main>
  );
}

function GameScene({
  phase,
  targetRef,
  onTelemetry,
  onPhaseChange,
  onFinish,
  onAudioCue,
}: {
  phase: Phase;
  targetRef: React.MutableRefObject<THREE.Vector2>;
  onTelemetry: (telemetry: Telemetry) => void;
  onPhaseChange: (phase: Phase) => void;
  onFinish: () => void;
  onAudioCue: (cue: AudioCue) => void;
}) {
  const course = useMemo(() => createCourse(), []);
  const shipRef = useRef<THREE.Group>(null);
  const shipGlowRef = useRef<THREE.Mesh>(null);
  const tunnelRef = useRef<THREE.Group>(null);
  const flashRef = useRef<THREE.Mesh>(null);
  const playerRef = useRef(new THREE.Vector2(0, -0.1));
  const distanceRef = useRef(0);
  const phaseRef = useRef(phase);
  const boostTimerRef = useRef(0);
  const magnetTimerRef = useRef(0);
  const finishSentRef = useRef(false);
  const telemetryRef = useRef<Telemetry>({ ...initialTelemetry });
  const collectedRef = useRef(new Set<string>());
  const gateRef = useRef(new Set<string>());
  const hazardRef = useRef(new Set<string>());
  const nearMissRef = useRef(new Set<string>());
  const shardRuntimeRef = useRef<Map<string, ShardRuntime>>(createShardRuntime(course.shards));
  const gateRuntimeRef = useRef<Map<string, GateRuntime>>(createGateRuntime(course.gates));
  const hazardRuntimeRef = useRef<Map<string, HazardRuntime>>(createHazardRuntime(course.hazards));
  const pulseRef = useRef(0);
  const ringPulseRef = useRef(0);
  const damagePulseRef = useRef(0);
  const nearMissPulseRef = useRef(0);
  const lastTelemetryPushRef = useRef(0);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;
    const isRunning = phaseRef.current === "running" || phaseRef.current === "boost";
    const telemetry = telemetryRef.current;
    const player = playerRef.current;
    player.lerp(targetRef.current, Math.min(1, delta * 8.4));

    if (shipRef.current) {
      shipRef.current.position.set(player.x, player.y, 0);
      shipRef.current.rotation.z = THREE.MathUtils.lerp(shipRef.current.rotation.z, -player.x * 0.18, delta * 6);
      shipRef.current.rotation.x = THREE.MathUtils.lerp(shipRef.current.rotation.x, player.y * 0.1, delta * 6);
    }

    if (shipGlowRef.current) {
      const scale = 1.2 + Math.sin(time * 9) * 0.08 + pulseRef.current * 0.22 + ringPulseRef.current * 0.24;
      shipGlowRef.current.scale.setScalar(scale);
    }

    if (flashRef.current) {
      const material = flashRef.current.material as THREE.MeshBasicMaterial;
      material.color.set("#ff2f7d");
      material.opacity = Math.max(0, damagePulseRef.current * 0.48);
      flashRef.current.scale.setScalar(1 + damagePulseRef.current * 3.4);
    }

    if (tunnelRef.current) {
      const courseProgress = distanceRef.current / COURSE_LENGTH;
      const finalSurge = Math.max(0, (courseProgress - 0.82) / 0.18);
      tunnelRef.current.rotation.z += delta * ((phaseRef.current === "boost" ? 0.36 : 0.15) + courseProgress * 0.18 + finalSurge * 0.34);
    }

    pulseRef.current = Math.max(0, pulseRef.current - delta * 2.8);
    ringPulseRef.current = Math.max(0, ringPulseRef.current - delta * 1.8);
    damagePulseRef.current = Math.max(0, damagePulseRef.current - delta * 2.25);
    nearMissPulseRef.current = Math.max(0, nearMissPulseRef.current - delta * 3.2);

    if (isRunning) {
      if (boostTimerRef.current > 0) {
        boostTimerRef.current = Math.max(0, boostTimerRef.current - delta);
        if (boostTimerRef.current === 0 && phaseRef.current === "boost") {
          phaseRef.current = "running";
          onPhaseChange("running");
        }
      }
      magnetTimerRef.current = Math.max(0, magnetTimerRef.current - delta);

      const boosted = boostTimerRef.current > 0;
      const courseProgress = distanceRef.current / COURSE_LENGTH;
      const finalSurge = Math.max(0, (courseProgress - 0.78) / 0.22);
      const speed = boosted
        ? BOOST_SPEED + courseProgress * 12 + finalSurge * 7
        : BASE_SPEED + courseProgress * 11.5 + finalSurge * 7 + Math.min(7, telemetry.combo * 0.065);
      distanceRef.current = Math.min(COURSE_LENGTH, distanceRef.current + speed * delta);
      telemetry.distance = distanceRef.current;
      telemetry.boost = boosted ? Math.max(0, (boostTimerRef.current / 4.2) * 100) : telemetry.boost;
      telemetry.magnet = Math.max(magnetTimerRef.current / RING_MAGNET_DURATION, boosted ? 1 : 0) * 100;

      updateShardAttraction(course.shards, {
        player,
        distance: distanceRef.current,
        delta,
        boosted,
        magnetActive: telemetry.magnet > 0,
        collected: collectedRef.current,
        shardRuntime: shardRuntimeRef.current,
      });
      for (const gateState of gateRuntimeRef.current.values()) {
        gateState.pulse = Math.max(0, gateState.pulse - delta * 1.35);
        gateState.miss = Math.max(0, gateState.miss - delta * 1.75);
      }
      for (const hazardState of hazardRuntimeRef.current.values()) {
        hazardState.near = Math.max(0, hazardState.near - delta * 2.4);
      }

      resolveCollisions(course, {
        player,
        distance: distanceRef.current,
        boosted,
        telemetry,
        collected: collectedRef.current,
        gates: gateRef.current,
        hazards: hazardRef.current,
        nearMisses: nearMissRef.current,
        shardRuntime: shardRuntimeRef.current,
        gateRuntime: gateRuntimeRef.current,
        hazardRuntime: hazardRuntimeRef.current,
        shardPulse: () => {
          pulseRef.current = Math.max(pulseRef.current, 0.24);
          onAudioCue("shard");
        },
        pulse: () => {
          pulseRef.current = 0.72;
        },
        ringPulse: () => {
          ringPulseRef.current = 1;
          magnetTimerRef.current = Math.max(magnetTimerRef.current, RING_MAGNET_DURATION);
          onAudioCue("ring");
        },
        damagePulse: () => {
          damagePulseRef.current = 1;
          onAudioCue("damage");
        },
        nearMissPulse: () => {
          nearMissPulseRef.current = 1;
          onAudioCue("near");
        },
        triggerBoost: () => {
          boostTimerRef.current = 4.2;
          telemetry.boost = 100;
          phaseRef.current = "boost";
          onPhaseChange("boost");
          onAudioCue("boost");
        },
      });

      if (telemetry.shield <= 0) {
        telemetry.shield = 35;
        telemetry.combo = 0;
        distanceRef.current = Math.max(0, distanceRef.current - 26);
        damagePulseRef.current = 1;
      }

      if (distanceRef.current >= COURSE_LENGTH && !finishSentRef.current) {
        finishSentRef.current = true;
        phaseRef.current = "finish";
        onFinish();
      }
    }

    if (time - lastTelemetryPushRef.current > 0.08 || phaseRef.current === "finish") {
      lastTelemetryPushRef.current = time;
      onTelemetry({ ...telemetryRef.current });
    }
  });

  return (
    <>
      <ambientLight intensity={0.32} />
      <pointLight position={[0, 2.2, 4]} intensity={18} color="#7cc8ff" />
      <pointLight position={[-3, -1.8, 0]} intensity={9} color="#ff63d8" />
      <pointLight position={[3.2, 1.5, -8]} intensity={7} color="#fff08c" />
      <Stars radius={86} depth={52} count={2400} factor={4.8} saturation={0.9} fade speed={1.55} />
      <Sparkles count={170} scale={[10, 5.6, 38]} size={1.55} speed={0.82} color="#9df2ff" opacity={0.52} />

      <group ref={tunnelRef}>
        <SpeedTunnel distanceRef={distanceRef} />
      </group>

      {course.shards.map((shard) => (
        <ShardNode
          key={shard.id}
          shard={shard}
          distanceRef={distanceRef}
          collectedRef={collectedRef}
          runtimeRef={shardRuntimeRef}
        />
      ))}
      {course.gates.map((gate) => (
        <GateNode
          key={gate.id}
          gate={gate}
          distanceRef={distanceRef}
          passedRef={gateRef}
          runtimeRef={gateRuntimeRef}
        />
      ))}
      {course.hazards.map((hazard) => (
        <HazardNode
          key={hazard.id}
          hazard={hazard}
          distanceRef={distanceRef}
          hitRef={hazardRef}
          runtimeRef={hazardRuntimeRef}
        />
      ))}

      <Ship shipRef={shipRef} glowRef={shipGlowRef} />
      <RingFocusEffect playerRef={playerRef} pulseRef={ringPulseRef} />
      <NearMissWake playerRef={playerRef} pulseRef={nearMissPulseRef} />
      <FinalSprintEffect playerRef={playerRef} distanceRef={distanceRef} />
      <mesh ref={flashRef} position={[0, 0, -0.1]}>
        <sphereGeometry args={[1.35, 36, 36]} />
        <meshBasicMaterial color="#8ffcff" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>

      {(phase === "finish" || phase === "result") && <ConstellationFinale telemetry={telemetryRef.current} />}
    </>
  );
}

function SpeedTunnel({ distanceRef }: { distanceRef: React.MutableRefObject<number> }) {
  const rings = useMemo(
    () =>
      Array.from({ length: 40 }, (_, index) => ({
        id: index,
        z: -index * 3 - 4,
        radius: 3.25 + Math.sin(index * 0.7) * 0.22,
      })),
    [],
  );
  const streamLines = useMemo(
    () =>
      Array.from({ length: 13 }, (_, index) => {
        const angle = (Math.PI * 2 * index) / 13;
        const x = Math.cos(angle) * 3.9;
        const y = Math.sin(angle) * 2.45;
        return {
          id: index,
          points: [
            [x, y, 2.4],
            [x * 0.42, y * 0.42, -78],
          ] as [number, number, number][],
          color: index % 3 === 0 ? "#ff68df" : index % 3 === 1 ? "#42f5ff" : "#fff08c",
          opacity: index % 3 === 2 ? 0.2 : 0.28,
          lineWidth: index % 3 === 1 ? 2 : 1,
        };
      }),
    [],
  );

  return (
    <group>
      {rings.map((ring) => (
        <TunnelRing key={ring.id} ring={ring} distanceRef={distanceRef} />
      ))}
      {streamLines.map((line) => (
        <Line
          key={line.id}
          points={line.points}
          color={line.color}
          transparent
          opacity={line.opacity}
          lineWidth={line.lineWidth}
        />
      ))}
    </group>
  );
}

function TunnelRing({
  ring,
  distanceRef,
}: {
  ring: { id: number; z: number; radius: number };
  distanceRef: React.MutableRefObject<number>;
}) {
  const ref = useRef<THREE.Group>(null);
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);

  useFrame(() => {
    if (!ref.current) return;
    const z = ((ring.z + distanceRef.current * 0.6 + 120) % 120) - 104;
    const progress = distanceRef.current / COURSE_LENGTH;
    const finalSurge = Math.max(0, (progress - 0.82) / 0.18);
    ref.current.position.z = z;
    ref.current.rotation.z = ring.id * 0.31 + distanceRef.current * 0.006;
    ref.current.scale.setScalar(1 + finalSurge * 0.1);
    if (outerRef.current) {
      (outerRef.current.material as THREE.MeshBasicMaterial).opacity = 0.32 + finalSurge * 0.2;
    }
    if (innerRef.current) {
      (innerRef.current.material as THREE.MeshBasicMaterial).opacity = 0.13 + finalSurge * 0.16;
    }
  });

  return (
    <group ref={ref} position={[0, 0, ring.z]}>
      <mesh ref={outerRef}>
        <torusGeometry args={[ring.radius, 0.012, 8, 96]} />
        <meshBasicMaterial color={ring.id % 3 === 0 ? "#ff7fe8" : "#5ce8ff"} transparent opacity={0.32} />
      </mesh>
      <mesh ref={innerRef} rotation={[0, 0, Math.PI / 4]}>
        <torusGeometry args={[ring.radius * 0.72, 0.006, 8, 80]} />
        <meshBasicMaterial color={ring.id % 2 === 0 ? "#fff08c" : "#7dffbf"} transparent opacity={0.13} />
      </mesh>
    </group>
  );
}

function ShardNode({
  shard,
  distanceRef,
  collectedRef,
  runtimeRef,
}: {
  shard: Shard;
  distanceRef: React.MutableRefObject<number>;
  collectedRef: React.MutableRefObject<Set<string>>;
  runtimeRef: React.MutableRefObject<Map<string, ShardRuntime>>;
}) {
  const ref = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const auraRef = useRef<THREE.Mesh>(null);
  const burstRef = useRef<THREE.Mesh>(null);
  const burstRingRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const runtime = runtimeRef.current.get(shard.id);
    if (!runtime) return;
    const z = shard.distance - distanceRef.current;
    const collected = collectedRef.current.has(shard.id);
    const visible = (!collected || runtime.burst > 0.04) && z > -5 && z < 55;
    ref.current.visible = visible;
    if (!visible) return;
    const drift = distance2(runtime.x, runtime.y, shard.x, shard.y);
    const pullGlow = Math.min(1, drift / 0.72);
    ref.current.position.set(runtime.x, runtime.y, -z);
    ref.current.rotation.y = state.clock.elapsedTime * 2 + shard.distance;
    ref.current.rotation.z = state.clock.elapsedTime * 1.5;
    const activeScale = collected ? 0.24 + runtime.burst * 1.35 : 1 + pullGlow * 0.48;
    ref.current.scale.setScalar(activeScale);

    if (coreRef.current) {
      const material = coreRef.current.material as THREE.MeshStandardMaterial;
      material.emissiveIntensity = collected ? 3.2 * runtime.burst : 2.6 + pullGlow * 2.4;
    }
    if (auraRef.current) {
      const material = auraRef.current.material as THREE.MeshBasicMaterial;
      auraRef.current.scale.setScalar(1.75 + pullGlow * 1.2 + runtime.burst * 0.85);
      material.opacity = collected ? runtime.burst * 0.16 : 0.18 + pullGlow * 0.22;
    }
    if (burstRef.current) {
      const material = burstRef.current.material as THREE.MeshBasicMaterial;
      burstRef.current.scale.setScalar(0.45 + (1 - runtime.burst) * 0.82);
      material.opacity = runtime.burst * 0.15;
    }
    if (burstRingRef.current) {
      const material = burstRingRef.current.material as THREE.MeshBasicMaterial;
      burstRingRef.current.scale.setScalar(0.55 + (1 - runtime.burst) * 1.0);
      material.opacity = runtime.burst * 0.26;
    }
  });

  return (
    <group ref={ref}>
      <mesh ref={coreRef}>
        <octahedronGeometry args={[0.105, 0]} />
        <meshStandardMaterial color="#fff3a6" emissive="#ffd45d" emissiveIntensity={2.6} roughness={0.22} metalness={0.18} />
      </mesh>
      <mesh ref={auraRef} scale={[2.4, 2.4, 2.4]}>
        <sphereGeometry args={[0.08, 16, 16]} />
        <meshBasicMaterial color="#fff0a0" transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={burstRef}>
        <sphereGeometry args={[0.14, 20, 20]} />
        <meshBasicMaterial color="#fff08c" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={burstRingRef}>
        <torusGeometry args={[0.16, 0.008, 8, 40]} />
        <meshBasicMaterial color="#ffe76b" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

function GateNode({
  gate,
  distanceRef,
  passedRef,
  runtimeRef,
}: {
  gate: Gate;
  distanceRef: React.MutableRefObject<number>;
  passedRef: React.MutableRefObject<Set<string>>;
  runtimeRef: React.MutableRefObject<Map<string, GateRuntime>>;
}) {
  const ref = useRef<THREE.Group>(null);
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const pulseRef = useRef<THREE.Mesh>(null);
  const successCoreRef = useRef<THREE.Mesh>(null);
  const missRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const runtime = runtimeRef.current.get(gate.id);
    if (!runtime) return;
    const z = gate.distance - distanceRef.current;
    const resolved = passedRef.current.has(gate.id);
    const visible = z > -7 && z < 62 && (!resolved || runtime.pulse > 0.02 || runtime.miss > 0.02);
    ref.current.visible = visible;
    if (!visible) return;
    ref.current.position.set(gate.x, gate.y, -z);
    ref.current.rotation.z = state.clock.elapsedTime * 0.7 + gate.distance * 0.03;
    ref.current.scale.setScalar(resolved ? 0.88 + runtime.miss * 0.22 + runtime.pulse * 1.52 : 1);
    if (outerRef.current) {
      const material = outerRef.current.material as THREE.MeshBasicMaterial;
      material.opacity = resolved ? runtime.pulse * 0.95 + runtime.miss * 0.32 : 0.78;
      material.color.set(runtime.pulse > 0.02 ? "#fff2a5" : runtime.miss > 0.02 ? "#46516d" : "#78f8ff");
    }
    if (innerRef.current) {
      const material = innerRef.current.material as THREE.MeshBasicMaterial;
      material.opacity = resolved ? runtime.pulse * 0.62 + runtime.miss * 0.1 : 0.48;
      material.color.set(runtime.miss > 0.02 ? "#6c4b88" : "#ff70dc");
    }
    if (haloRef.current) {
      const material = haloRef.current.material as THREE.MeshBasicMaterial;
      const breathing = 0.5 + Math.sin(state.clock.elapsedTime * 5 + gate.distance) * 0.5;
      haloRef.current.scale.setScalar(1.02 + breathing * 0.07 + runtime.pulse * 0.55);
      material.opacity = resolved ? runtime.pulse * 0.58 + runtime.miss * 0.06 : 0.22 + breathing * 0.08;
      material.color.set(runtime.miss > 0.02 ? "#4a3d66" : "#8ffcff");
    }
    if (pulseRef.current) {
      const material = pulseRef.current.material as THREE.MeshBasicMaterial;
      pulseRef.current.scale.setScalar(1.1 + (1 - runtime.pulse) * 2.8);
      material.opacity = runtime.pulse * 0.62;
    }
    if (successCoreRef.current) {
      const material = successCoreRef.current.material as THREE.MeshBasicMaterial;
      successCoreRef.current.scale.setScalar(0.5 + (1 - runtime.pulse) * 3.4);
      material.opacity = runtime.pulse * 0.42;
    }
    if (missRef.current) {
      const material = missRef.current.material as THREE.MeshBasicMaterial;
      missRef.current.scale.setScalar(0.86 + (1 - runtime.miss) * 1.65);
      material.opacity = runtime.miss * 0.32;
    }
  });

  return (
    <group ref={ref}>
      <mesh ref={outerRef}>
        <torusGeometry args={[gate.radius, 0.035, 12, 96]} />
        <meshBasicMaterial color={passedRef.current.has(gate.id) ? "#fff2a5" : "#78f8ff"} transparent opacity={0.78} />
      </mesh>
      <mesh ref={innerRef}>
        <torusGeometry args={[gate.radius * 0.73, 0.01, 8, 80]} />
        <meshBasicMaterial color="#ff70dc" transparent opacity={0.48} />
      </mesh>
      <mesh ref={haloRef}>
        <torusGeometry args={[gate.radius * 1.28, 0.018, 10, 96]} />
        <meshBasicMaterial color="#8ffcff" transparent opacity={0.28} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={pulseRef}>
        <torusGeometry args={[gate.radius * 1.18, 0.026, 12, 96]} />
        <meshBasicMaterial color="#fff08c" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={successCoreRef}>
        <sphereGeometry args={[gate.radius * 0.52, 28, 28]} />
        <meshBasicMaterial color="#fff6b8" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={missRef}>
        <torusGeometry args={[gate.radius * 0.96, 0.02, 10, 96]} />
        <meshBasicMaterial color="#3c4861" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <Line
        points={[
          [-gate.radius * 0.42, 0, 0.02],
          [gate.radius * 0.42, 0, 0.02],
        ]}
        color="#fff8c9"
        transparent
        opacity={0.52}
        lineWidth={3}
      />
    </group>
  );
}

function HazardNode({
  hazard,
  distanceRef,
  hitRef,
  runtimeRef,
}: {
  hazard: Hazard;
  distanceRef: React.MutableRefObject<number>;
  hitRef: React.MutableRefObject<Set<string>>;
  runtimeRef: React.MutableRefObject<Map<string, HazardRuntime>>;
}) {
  const ref = useRef<THREE.Group>(null);
  const auraRef = useRef<THREE.Mesh>(null);
  const ringARef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);
  const nearSparkRef = useRef<THREE.Mesh>(null);
  const nearCoreRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const runtime = runtimeRef.current.get(hazard.id);
    if (!runtime) return;
    const z = hazard.distance - distanceRef.current;
    const visible = z > -6 && z < 55 && (!hitRef.current.has(hazard.id) || runtime.near > 0.02 || z > -2.4);
    ref.current.visible = visible;
    if (!visible) return;
    ref.current.position.set(hazard.x, hazard.y, -z);
    ref.current.rotation.x = state.clock.elapsedTime * hazard.spin;
    ref.current.rotation.y = state.clock.elapsedTime * (hazard.spin * 0.7);
    ref.current.scale.setScalar(hitRef.current.has(hazard.id) ? hazard.scale * 0.62 : hazard.scale);
    const hit = hitRef.current.has(hazard.id);
    if (auraRef.current) {
      const material = auraRef.current.material as THREE.MeshBasicMaterial;
      auraRef.current.scale.setScalar(hit ? 1.25 : 1.62 + Math.sin(state.clock.elapsedTime * 4 + hazard.distance) * 0.08);
      material.opacity = hit ? 0.06 : 0.2;
    }
    if (ringARef.current) {
      ringARef.current.rotation.z = state.clock.elapsedTime * 1.8;
      (ringARef.current.material as THREE.MeshBasicMaterial).opacity = hit ? 0.05 : 0.34;
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.x = state.clock.elapsedTime * 1.25;
      ringBRef.current.rotation.z = -state.clock.elapsedTime * 1.5;
      (ringBRef.current.material as THREE.MeshBasicMaterial).opacity = hit ? 0.04 : 0.22;
    }
    if (nearSparkRef.current) {
      const material = nearSparkRef.current.material as THREE.MeshBasicMaterial;
      nearSparkRef.current.rotation.z = state.clock.elapsedTime * 2.8;
      nearSparkRef.current.scale.setScalar(0.7 + (1 - runtime.near) * 2.8);
      material.opacity = runtime.near * 0.58;
    }
    if (nearCoreRef.current) {
      const material = nearCoreRef.current.material as THREE.MeshBasicMaterial;
      nearCoreRef.current.scale.setScalar(0.8 + (1 - runtime.near) * 1.9);
      material.opacity = runtime.near * 0.34;
    }
  });

  return (
    <group ref={ref}>
      <mesh>
        <icosahedronGeometry args={[0.34, 0]} />
        <meshStandardMaterial color="#1b0c25" emissive="#9f2fff" emissiveIntensity={0.82} roughness={0.42} metalness={0.26} />
      </mesh>
      <mesh scale={[1.48, 1.48, 1.48]}>
        <icosahedronGeometry args={[0.34, 0]} />
        <meshBasicMaterial color="#ff3d8b" transparent opacity={0.16} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={auraRef} scale={[1.62, 1.62, 1.62]}>
        <sphereGeometry args={[0.34, 18, 18]} />
        <meshBasicMaterial color="#b32dff" transparent opacity={0.2} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={ringARef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.48, 0.014, 8, 68]} />
        <meshBasicMaterial color="#ff4fa3" transparent opacity={0.34} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={ringBRef} rotation={[0.72, 0.1, 0]}>
        <torusGeometry args={[0.62, 0.008, 8, 68]} />
        <meshBasicMaterial color="#7c3dff" transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={nearSparkRef}>
        <torusGeometry args={[0.78, 0.02, 8, 80]} />
        <meshBasicMaterial color="#d9a6ff" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={nearCoreRef}>
        <sphereGeometry args={[0.42, 20, 20]} />
        <meshBasicMaterial color="#a98cff" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Ship({
  shipRef,
  glowRef,
}: {
  shipRef: React.RefObject<THREE.Group | null>;
  glowRef: React.RefObject<THREE.Mesh | null>;
}) {
  return (
    <group ref={shipRef}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.22, 0.68, 4]} />
        <meshStandardMaterial color="#e9feff" emissive="#6df6ff" emissiveIntensity={2.6} roughness={0.16} metalness={0.4} />
      </mesh>
      <mesh position={[0, -0.03, 0.18]} scale={[0.75, 0.28, 1]}>
        <sphereGeometry args={[0.22, 24, 24]} />
        <meshStandardMaterial color="#7ff7c5" emissive="#25ffc5" emissiveIntensity={1.8} />
      </mesh>
      <mesh position={[-0.24, -0.03, 0.04]} rotation={[0.12, 0, 0.45]} scale={[0.58, 0.1, 0.26]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#d8ffff" emissive="#42f5ff" emissiveIntensity={1.8} roughness={0.2} metalness={0.32} />
      </mesh>
      <mesh position={[0.24, -0.03, 0.04]} rotation={[0.12, 0, -0.45]} scale={[0.58, 0.1, 0.26]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#fff2b8" emissive="#ffca4d" emissiveIntensity={1.45} roughness={0.2} metalness={0.32} />
      </mesh>
      <mesh ref={glowRef} scale={[1.2, 1.2, 1.2]}>
        <sphereGeometry args={[0.35, 32, 32]} />
        <meshBasicMaterial color="#5ff7ff" transparent opacity={0.24} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <Line
        points={[
          [0, 0, 0.34],
          [0, -0.02, 1.3],
          [0, -0.04, 2.4],
        ]}
        color="#8ffcff"
        transparent
        opacity={0.8}
        lineWidth={6}
      />
      <Line
        points={[
          [0, 0.02, 0.14],
          [0, 0.04, 2.1],
          [0, 0.05, 3.45],
        ]}
        color="#eaffff"
        transparent
        opacity={0.36}
        lineWidth={10}
      />
      <Line
        points={[
          [-0.08, 0, 0.24],
          [-0.48, -0.08, 1.85],
          [-0.72, -0.14, 2.72],
        ]}
        color="#ff79dd"
        transparent
        opacity={0.62}
        lineWidth={3}
      />
      <Line
        points={[
          [0.08, 0, 0.24],
          [0.48, -0.08, 1.85],
          [0.72, -0.14, 2.72],
        ]}
        color="#fff08c"
        transparent
        opacity={0.56}
        lineWidth={3}
      />
    </group>
  );
}

function RingFocusEffect({
  playerRef,
  pulseRef,
}: {
  playerRef: React.MutableRefObject<THREE.Vector2>;
  pulseRef: React.MutableRefObject<number>;
}) {
  const ref = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const ringARef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const pulse = pulseRef.current;
    ref.current.visible = pulse > 0.02;
    if (!ref.current.visible) return;
    ref.current.position.set(playerRef.current.x, playerRef.current.y, -0.12);
    ref.current.rotation.z = state.clock.elapsedTime * 0.7;
    ref.current.scale.setScalar(0.74 + (1 - pulse) * 0.86);
    if (coreRef.current) {
      const material = coreRef.current.material as THREE.MeshBasicMaterial;
      coreRef.current.scale.setScalar(0.6 + pulse * 1.3);
      material.opacity = pulse * 0.42;
    }
    if (ringARef.current) {
      const material = ringARef.current.material as THREE.MeshBasicMaterial;
      ringARef.current.scale.setScalar(0.75 + (1 - pulse) * 2.1);
      material.opacity = pulse * 0.62;
    }
    if (ringBRef.current) {
      const material = ringBRef.current.material as THREE.MeshBasicMaterial;
      ringBRef.current.rotation.z = -state.clock.elapsedTime * 1.8;
      ringBRef.current.scale.setScalar(0.45 + (1 - pulse) * 1.45);
      material.opacity = pulse * 0.38;
    }
  });

  return (
    <group ref={ref} visible={false}>
      <mesh ref={coreRef}>
        <sphereGeometry args={[0.58, 28, 28]} />
        <meshBasicMaterial color="#fff7bc" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={ringARef}>
        <torusGeometry args={[0.82, 0.025, 10, 96]} />
        <meshBasicMaterial color="#fff08c" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={ringBRef} rotation={[0, 0, Math.PI / 4]}>
        <torusGeometry args={[0.56, 0.018, 10, 96]} />
        <meshBasicMaterial color="#8ffcff" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <Line
        points={[
          [-1.2, 0, 0.03],
          [-0.28, 0, 0.02],
          [0, 0, 0],
          [0.28, 0, 0.02],
          [1.2, 0, 0.03],
        ]}
        color="#fff8c9"
        transparent
        opacity={0.68}
        lineWidth={4}
      />
      <Line
        points={[
          [0, -0.9, 0.02],
          [0, -0.24, 0.01],
          [0, 0, 0],
          [0, 0.24, 0.01],
          [0, 0.9, 0.02],
        ]}
        color="#8ffcff"
        transparent
        opacity={0.42}
        lineWidth={3}
      />
    </group>
  );
}

function NearMissWake({
  playerRef,
  pulseRef,
}: {
  playerRef: React.MutableRefObject<THREE.Vector2>;
  pulseRef: React.MutableRefObject<number>;
}) {
  const ref = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const pulse = pulseRef.current;
    ref.current.visible = pulse > 0.02;
    if (!ref.current.visible) return;
    ref.current.position.set(playerRef.current.x, playerRef.current.y, -0.08);
    ref.current.rotation.z = -state.clock.elapsedTime * 1.4;
    if (ringRef.current) {
      const material = ringRef.current.material as THREE.MeshBasicMaterial;
      ringRef.current.scale.setScalar(0.72 + (1 - pulse) * 1.7);
      material.opacity = pulse * 0.42;
    }
  });

  return (
    <group ref={ref} visible={false}>
      <mesh ref={ringRef}>
        <torusGeometry args={[0.58, 0.018, 8, 72]} />
        <meshBasicMaterial color="#d6a2ff" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <Line
        points={[
          [-0.68, -0.2, 0.02],
          [-0.28, -0.04, 0.01],
          [0.28, 0.04, 0.01],
          [0.68, 0.2, 0.02],
        ]}
        color="#ff8fe6"
        transparent
        opacity={0.46}
        lineWidth={3}
      />
    </group>
  );
}

function FinalSprintEffect({
  playerRef,
  distanceRef,
}: {
  playerRef: React.MutableRefObject<THREE.Vector2>;
  distanceRef: React.MutableRefObject<number>;
}) {
  const ref = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const progress = distanceRef.current / COURSE_LENGTH;
    const intensity = THREE.MathUtils.clamp((progress - 0.85) / 0.15, 0, 1);
    ref.current.visible = intensity > 0.01;
    if (!ref.current.visible) return;
    const beat = 0.5 + Math.sin(state.clock.elapsedTime * 12) * 0.5;
    ref.current.position.set(playerRef.current.x, playerRef.current.y, -0.18);
    ref.current.rotation.z = state.clock.elapsedTime * (0.7 + intensity * 1.4);
    ref.current.scale.setScalar(1 + intensity * 0.2);
    if (glowRef.current) {
      const material = glowRef.current.material as THREE.MeshBasicMaterial;
      glowRef.current.scale.setScalar(1.2 + intensity * 2.7 + beat * intensity * 0.35);
      material.opacity = intensity * 0.18;
    }
    if (ringRef.current) {
      const material = ringRef.current.material as THREE.MeshBasicMaterial;
      ringRef.current.scale.setScalar(0.8 + intensity * 2.2);
      material.opacity = intensity * 0.46;
    }
    if (ringBRef.current) {
      const material = ringBRef.current.material as THREE.MeshBasicMaterial;
      ringBRef.current.rotation.z = -state.clock.elapsedTime * 2.1;
      ringBRef.current.scale.setScalar(0.5 + intensity * 1.5);
      material.opacity = intensity * 0.3;
    }
  });

  return (
    <group ref={ref} visible={false}>
      <mesh ref={glowRef}>
        <sphereGeometry args={[0.58, 28, 28]} />
        <meshBasicMaterial color="#fff5a8" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={ringRef}>
        <torusGeometry args={[0.8, 0.018, 10, 96]} />
        <meshBasicMaterial color="#fff08c" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={ringBRef} rotation={[0, 0, Math.PI / 4]}>
        <torusGeometry args={[0.54, 0.014, 10, 96]} />
        <meshBasicMaterial color="#8ffcff" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <Line
        points={[
          [-0.18, -0.02, 0.2],
          [-0.48, -0.06, 1.4],
          [-0.76, -0.12, 3.1],
        ]}
        color="#fff08c"
        transparent
        opacity={0.62}
        lineWidth={5}
      />
      <Line
        points={[
          [0.18, -0.02, 0.2],
          [0.48, -0.06, 1.4],
          [0.76, -0.12, 3.1],
        ]}
        color="#8ffcff"
        transparent
        opacity={0.56}
        lineWidth={5}
      />
    </group>
  );
}

function ConstellationFinale({ telemetry }: { telemetry: Telemetry }) {
  const points = useMemo(() => {
    const count = Math.max(7, Math.min(14, Math.round(telemetry.bestCombo / 4) + 7));
    return Array.from({ length: count }, (_, index) => {
      const angle = (Math.PI * 2 * index) / count + Math.sin(index) * 0.22;
      const radius = 1.15 + (index % 3) * 0.34;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.72, -7.5 - index * 0.05] as [number, number, number];
    });
  }, [telemetry.bestCombo]);

  return (
    <group position={[0, 0.12, 0]}>
      <Line points={points} color="#fff2a5" transparent opacity={0.9} lineWidth={3} />
      {points.map((point, index) => (
        <mesh key={index} position={point}>
          <sphereGeometry args={[0.055, 16, 16]} />
          <meshBasicMaterial color={index % 2 ? "#8ffcff" : "#fff2a5"} />
        </mesh>
      ))}
      <Sparkles count={80} scale={[4.2, 2.4, 2.4]} size={2.8} speed={0.7} color="#fff0a0" opacity={0.92} />
    </group>
  );
}

function createShardRuntime(shards: Shard[]) {
  return new Map<string, ShardRuntime>(shards.map((shard) => [shard.id, { x: shard.x, y: shard.y, burst: 0 }]));
}

function createGateRuntime(gates: Gate[]) {
  return new Map<string, GateRuntime>(gates.map((gate) => [gate.id, { pulse: 0, miss: 0 }]));
}

function createHazardRuntime(hazards: Hazard[]) {
  return new Map<string, HazardRuntime>(hazards.map((hazard) => [hazard.id, { near: 0 }]));
}

function updateShardAttraction(
  shards: Shard[],
  {
    player,
    distance,
    delta,
    boosted,
    magnetActive,
    collected,
    shardRuntime,
  }: {
    player: THREE.Vector2;
    distance: number;
    delta: number;
    boosted: boolean;
    magnetActive: boolean;
    collected: Set<string>;
    shardRuntime: Map<string, ShardRuntime>;
  },
) {
  const pullRadius = magnetActive ? (boosted ? 2.95 : 2.35) : 0.98;
  const basePullSpeed = magnetActive ? (boosted ? 11.8 : 10.2) : 4.4;

  for (const shard of shards) {
    const state = shardRuntime.get(shard.id);
    if (!state) continue;

    if (collected.has(shard.id)) {
      state.burst = Math.max(0, state.burst - delta * 4.8);
      continue;
    }

    const z = shard.distance - distance;
    const isNearLane = z > -4.5 && z < (magnetActive ? 38 : 28);
    if (!isNearLane) {
      state.x = THREE.MathUtils.lerp(state.x, shard.x, Math.min(1, delta * 2.2));
      state.y = THREE.MathUtils.lerp(state.y, shard.y, Math.min(1, delta * 2.2));
      state.burst = Math.max(0, state.burst - delta * 4.8);
      continue;
    }

    const drift = distance2(player.x, player.y, state.x, state.y);
    if (drift < pullRadius) {
      const pull = Math.pow(1 - drift / pullRadius, magnetActive ? 0.95 : 1.45);
      const pullSpeed = basePullSpeed + (boosted ? 4.4 : 0);
      const depthEase = magnetActive ? THREE.MathUtils.clamp(1 - Math.max(0, z - 2) / 36, 0.22, 1) : 1;
      const captureEase = magnetActive ? THREE.MathUtils.clamp(1 - Math.max(0, z - 0.35) / 5.5, 0, 1) : 1;
      const seed = shard.distance * 0.073 + shard.x * 1.91 + shard.y * 2.73 + shard.value * 0.017;
      const orbitAngle = seed + z * 0.36;
      const orbitVariance = 0.78 + Math.sin(seed * 2.17) * 0.22;
      const orbitRadius = magnetActive ? 0.62 * (1 - captureEase) * orbitVariance : 0;
      // リング磁力では奥の星屑を少し回り込ませ、正面一列の待機を避ける。
      const targetX = player.x + Math.cos(orbitAngle) * orbitRadius + Math.sin(orbitAngle * 1.7) * orbitRadius * 0.2;
      const targetY = player.y + Math.sin(orbitAngle) * orbitRadius * 0.72 + Math.cos(orbitAngle * 1.3) * orbitRadius * 0.18;
      const amount = Math.min(1, delta * pullSpeed * (0.22 + pull * depthEase));
      state.x = THREE.MathUtils.lerp(state.x, targetX, amount);
      state.y = THREE.MathUtils.lerp(state.y, targetY, amount);
    } else {
      state.x = THREE.MathUtils.lerp(state.x, shard.x, Math.min(1, delta * 1.7));
      state.y = THREE.MathUtils.lerp(state.y, shard.y, Math.min(1, delta * 1.7));
    }

    state.burst = Math.max(0, state.burst - delta * 4.8);
  }
}

function resolveCollisions(
  course: Course,
  {
    player,
    distance,
    boosted,
    telemetry,
    collected,
    gates,
    hazards,
    nearMisses,
    shardRuntime,
    gateRuntime,
    hazardRuntime,
    shardPulse,
    pulse,
    ringPulse,
    damagePulse,
    nearMissPulse,
    triggerBoost,
  }: {
    player: THREE.Vector2;
    distance: number;
    boosted: boolean;
    telemetry: Telemetry;
    collected: Set<string>;
    gates: Set<string>;
    hazards: Set<string>;
    nearMisses: Set<string>;
    shardRuntime: Map<string, ShardRuntime>;
    gateRuntime: Map<string, GateRuntime>;
    hazardRuntime: Map<string, HazardRuntime>;
    shardPulse: () => void;
    pulse: () => void;
    ringPulse: () => void;
    damagePulse: () => void;
    nearMissPulse: () => void;
    triggerBoost: () => void;
  },
) {
  for (const shard of course.shards) {
    if (collected.has(shard.id)) continue;
    const runtime = shardRuntime.get(shard.id);
    if (!runtime) continue;
    const z = shard.distance - distance;
    if (z < -0.85 || z > 0.85) continue;
    const radius = boosted ? 1.16 : 0.56;
    if (distance2(player.x, player.y, runtime.x, runtime.y) > radius) continue;
    collected.add(shard.id);
    runtime.burst = 1;
    telemetry.collected += 1;
    telemetry.combo += 1;
    telemetry.bestCombo = Math.max(telemetry.bestCombo, telemetry.combo);
    telemetry.score += shard.value + telemetry.combo * 6;
    telemetry.boost = Math.min(100, telemetry.boost + 6.5 + Math.min(14, telemetry.combo * 0.1));
    shardPulse();
  }

  for (const gate of course.gates) {
    if (gates.has(gate.id)) continue;
    const z = gate.distance - distance;
    if (z > -0.12) continue;
    const drift = distance2(player.x, player.y, gate.x, gate.y);
    gates.add(gate.id);
    if (drift <= gate.radius * 1.06) {
      const gateState = gateRuntime.get(gate.id);
      if (gateState) gateState.pulse = 1;
      telemetry.gates += 1;
      telemetry.combo += 8;
      telemetry.bestCombo = Math.max(telemetry.bestCombo, telemetry.combo);
      telemetry.score += 520 + telemetry.combo * 18;
      telemetry.boost = Math.min(100, telemetry.boost + 38);
      ringPulse();
      pulse();
    } else {
      const gateState = gateRuntime.get(gate.id);
      if (gateState) gateState.miss = 1;
      telemetry.combo = Math.max(0, Math.floor(telemetry.combo * 0.55));
      telemetry.boost = Math.max(0, telemetry.boost - 16);
    }
  }

  for (const hazard of course.hazards) {
    if (hazards.has(hazard.id)) continue;
    const z = hazard.distance - distance;
    if (z < -0.9 || z > -0.05) continue;
    const drift = distance2(player.x, player.y, hazard.x, hazard.y);
    const hitRadius = hazard.scale * 0.56;
    const nearRadius = hazard.scale * 1.02;
    if (drift > hitRadius && drift <= nearRadius && !nearMisses.has(hazard.id)) {
      nearMisses.add(hazard.id);
      const hazardState = hazardRuntime.get(hazard.id);
      if (hazardState) hazardState.near = 1;
      telemetry.nearMisses += 1;
      telemetry.combo += 1;
      telemetry.bestCombo = Math.max(telemetry.bestCombo, telemetry.combo);
      telemetry.score += 150 + telemetry.combo * 6;
      telemetry.boost = Math.min(100, telemetry.boost + 5);
      nearMissPulse();
    }
    if (drift > hitRadius) continue;
    hazards.add(hazard.id);
    if (boosted) {
      telemetry.score += 240 + telemetry.combo * 8;
      telemetry.combo += 3;
      pulse();
      continue;
    }
    telemetry.hits += 1;
    telemetry.shield = Math.max(0, telemetry.shield - 24);
    telemetry.combo = 0;
    telemetry.boost = Math.max(0, telemetry.boost - 28);
    damagePulse();
  }

  if (!boosted && telemetry.boost >= 100) {
    triggerBoost();
  }
}

function createCourse(): Course {
  const shards: Shard[] = [];
  const gates: Gate[] = [];
  const hazards: Hazard[] = [];

  let shardIndex = 0;
  let gateIndex = 0;
  let hazardIndex = 0;
  const clampX = (value: number) => THREE.MathUtils.clamp(value, -2.82, 2.82);
  const clampY = (value: number) => THREE.MathUtils.clamp(value, -1.78, 1.78);

  const addShard = (distance: number, x: number, y: number, value = 24) => {
    shards.push({ id: `shard-${shardIndex}`, distance, x: clampX(x), y: clampY(y), value });
    shardIndex += 1;
  };

  const addHazard = (distance: number, x: number, y: number, scale = 0.96, spin = 1) => {
    hazards.push({ id: `hazard-${hazardIndex}`, distance, x: clampX(x), y: clampY(y), scale, spin });
    hazardIndex += 1;
  };

  const addGate = (distance: number, x: number, y: number, radius = 1.08) => {
    const gateX = clampX(x);
    const gateY = clampY(y);
    gates.push({ id: `gate-${gateIndex}`, distance, x: gateX, y: gateY, radius });

    for (let index = 0; index < 4; index += 1) {
      const offset = index - 1.5;
      addShard(distance - 12 + index * 3.2, gateX + offset * 0.16, gateY + Math.sin(index) * 0.1, 28);
    }
    for (let index = 0; index < 8; index += 1) {
      const angle = (Math.PI * 2 * index) / 8 + gateIndex * 0.55;
      const distanceOffset = 4.6 + index * 1.35;
      const ring = 0.36 + (index % 2) * 0.17;
      addShard(distance + distanceOffset, gateX + Math.cos(angle) * ring, gateY + Math.sin(angle) * ring * 0.72, 36);
    }

    gateIndex += 1;
  };

  for (let index = 0; index < 42; index += 1) {
    const distance = 12 + index * 4.65;
    const t = index / 41;
    const x = Math.sin(t * Math.PI * 2.1) * 0.92 + Math.sin(index * 0.26) * 0.24;
    const y = Math.cos(t * Math.PI * 1.55) * 0.7;
    addShard(distance, x, y, index % 7 === 0 ? 34 : 24);
  }

  addGate(38, 0.1, 0.1, 1.18);
  addGate(96, -0.92, 0.68, 1.14);
  addGate(158, 1.08, -0.54, 1.12);
  addHazard(58, 1.85, -1.02, 0.88, 1.1);
  addHazard(126, -2.05, -0.9, 0.92, 1.22);
  addHazard(188, 2.12, 0.92, 0.96, 1.34);

  const midGates = [
    [226, -1.42, 0.15],
    [282, 1.55, 0.86],
    [336, -1.72, -0.82],
    [392, 0.28, 0.98],
    [448, 1.64, -0.12],
  ] as const;

  midGates.forEach(([distance, x, y], index) => {
    addGate(distance, x, y, 1.08);
    addHazard(distance + 14, x + (index % 2 === 0 ? 1.08 : -1.08), y - 0.55, 1.02 + index * 0.03, 1.32 + index * 0.12);
    addHazard(distance + 24, x + (index % 2 === 0 ? -1.26 : 1.26), y + 0.62, 0.94 + index * 0.02, 1.12 + index * 0.1);
  });

  for (let index = 0; index < 42; index += 1) {
    const distance = 216 + index * 6.2;
    const t = index / 41;
    const side = index % 12 < 6 ? -1 : 1;
    const x = side * (1.25 + Math.sin(t * Math.PI * 4.2) * 0.48);
    const y = Math.sin(t * Math.PI * 5.1) * 1.05;
    addShard(distance, x, y, index % 5 === 0 ? 38 : 26);
  }

  const lateGates = [
    [506, -1.82, 0.92],
    [556, 1.88, -0.86],
    [608, -1.08, -1.1],
    [654, 1.18, 1.02],
    [704, 0.02, 0.04],
  ] as const;

  lateGates.forEach(([distance, x, y], index) => {
    addGate(distance, x, y, index === lateGates.length - 1 ? 1.18 : 1.03);
    addHazard(distance - 12, -x * 0.58, y * 0.72, 1.04 + index * 0.04, 1.48 + index * 0.16);
    addHazard(distance + 18, x * 0.52, -y * 0.86, 1.12 + index * 0.05, 1.68 + index * 0.18);
  });

  for (let index = 0; index < 44; index += 1) {
    const distance = 500 + index * 4.8;
    const t = index / 43;
    const x = Math.sin(t * Math.PI * 6.2) * (1.65 + t * 0.75);
    const y = Math.cos(t * Math.PI * 5.7) * (0.78 + t * 0.46);
    addShard(distance, x, y, index % 4 === 0 ? 42 : 28);
  }

  const surgeGates = [
    [752, -1.96, -0.18],
    [806, 1.94, 0.72],
    [862, -1.52, 1.04],
    [916, 1.28, -1.08],
    [956, 0.02, 0.02],
  ] as const;

  surgeGates.forEach(([distance, x, y], index) => {
    addGate(distance, x, y, index === surgeGates.length - 1 ? 1.08 : 0.98);
    addHazard(distance - 18, -x * 0.42, y * 0.86, 1.08 + index * 0.05, 1.7 + index * 0.18);
    addHazard(distance + 12, x * 0.7, -y * 0.72, 1.16 + index * 0.04, 1.9 + index * 0.2);
    if (index > 0) addHazard(distance + 26, -x * 0.9, y * 0.36, 0.98 + index * 0.03, 1.55 + index * 0.12);
  });

  for (let index = 0; index < 58; index += 1) {
    const distance = 726 + index * 4.05;
    const t = index / 57;
    const lane = Math.sin(t * Math.PI * 8.4);
    const squeeze = 1 - t * 0.22;
    const x = lane * (2.1 * squeeze) + Math.sin(index * 0.73) * 0.22;
    const y = Math.cos(t * Math.PI * 7.6) * (1.28 - t * 0.18);
    addShard(distance, x, y, index % 6 === 0 ? 46 : 30);
  }

  for (let index = 0; index < 6; index += 1) {
    const distance = 762 + index * 34;
    const x = Math.sin(index * 1.7) * 0.42;
    const y = Math.cos(index * 1.25) * 0.56;
    addHazard(distance, x, y, 1.02 + index * 0.035, 1.95 + index * 0.18);
  }

  return {
    shards: shards.sort((a, b) => a.distance - b.distance),
    gates: gates.sort((a, b) => a.distance - b.distance),
    hazards: hazards.sort((a, b) => a.distance - b.distance),
  };
}

function distance2(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax - bx, ay - by);
}

function calculateGrade(telemetry: Telemetry) {
  const score = telemetry.score + telemetry.bestCombo * 58 + telemetry.gates * 240 + telemetry.nearMisses * 95 - telemetry.hits * 260;
  if (score > 210000) return "S";
  if (score > 135000) return "A";
  if (score > 70000) return "B";
  return "C";
}

function getCurrentMission(phase: Phase, telemetry: Telemetry): Mission | null {
  if (phase === "ready" || phase === "finish" || phase === "result") return null;
  const progress = telemetry.distance / COURSE_LENGTH;

  if (telemetry.magnet > 0) {
    return {
      title: "磁力中に星屑をまとめ取り",
      detail: "リング直後の密集をなぞると大きく伸びます",
      progress: telemetry.magnet,
    };
  }

  if (progress < 0.28) {
    return {
      title: "星屑ラインを切らさない",
      detail: `まずは星屑45個を目標にします 現在${telemetry.collected}`,
      progress: Math.min(100, (telemetry.collected / 45) * 100),
    };
  }

  if (progress < 0.58) {
    return {
      title: "リングを5回くぐる",
      detail: `リング後の星屑で連鎖を伸ばします 現在${telemetry.gates}`,
      progress: Math.min(100, (telemetry.gates / 5) * 100),
    };
  }

  if (progress < 0.78) {
    return {
      title: "連鎖32を狙う",
      detail: `影を避けてコンボを維持します 現在${telemetry.combo}`,
      progress: Math.min(100, (telemetry.combo / 32) * 100),
    };
  }

  return {
    title: "終盤ラッシュを走り切る",
    detail: `リング優先で被弾を抑えます シールド${Math.round(telemetry.shield)}`,
    progress: Math.min(100, Math.max(0, ((progress - 0.78) / 0.22) * 100)),
  };
}

function getResultHighlights(telemetry: Telemetry) {
  const highlights = [
    telemetry.gates >= 10 ? "リング成功が多く、磁力ボーナスを得点に変えられています。" : "リング成功を増やすと、直後の星屑密集で点が伸びます。",
    telemetry.bestCombo >= 36 ? "連鎖維持が強く、星屑1個あたりの価値を高く保てています。" : "連鎖が切れると伸びが鈍ります。危ない影は避けてコンボ維持を優先しましょう。",
    telemetry.nearMisses >= 7 ? "影の横を抜ける判断が良く、ニアミス加点も取れています。" : "余裕がある場面だけ影の外周をかすめると、追加点を狙えます。",
  ];

  if (telemetry.hits === 0) highlights.push("ノーダメージ完走です。次はリングの精度でS評価を狙えます。");
  else highlights.push(`被弾${telemetry.hits}回。終盤は星屑より進路確保を優先すると安定します。`);

  return highlights;
}

function getResultTip(telemetry: Telemetry) {
  if (telemetry.hits >= 3) return "終盤は速度が上がるため、星屑より進路確保を優先すると評価が安定します。";
  if (telemetry.gates < 10) return "高得点の近道はリングです。リング中央を通り、直後の星屑密集をまとめて吸い込みましょう。";
  if (telemetry.bestCombo < 36) return "連鎖を伸ばすほど星屑とリングの価値が上がります。危険な影は無理にかすめず、連鎖維持を優先しましょう。";
  return "かなり良い航行です。S評価を狙うなら、終盤ラッシュでリング成功とノーダメージを両立しましょう。";
}

function getPhaseTitle(phase: Phase) {
  if (phase === "ready") return "光の機体、待機中";
  if (phase === "boost") return "BOOST STREAM";
  if (phase === "finish") return "星座を結晶化中";
  if (phase === "result") return "航行結果";
  return "DRIFT RUN";
}

function getPhaseCopy(phase: Phase, telemetry: Telemetry) {
  if (phase === "ready") return "星屑のラインをなぞり、リングをくぐった直後の密集地帯で大きく稼ぎます。";
  if (phase === "boost") return "光が臨界です。星屑を吸い込み、影を突き抜けられます。";
  if (phase === "finish") return "集めた星屑が軌跡になり、最後の星座へ変わります。";
  if (phase === "result") return `星屑${telemetry.collected}個、リング${telemetry.gates}回、ニアミス${telemetry.nearMisses}回、最高連鎖${telemetry.bestCombo}。`;
  if (telemetry.magnet > 0) return "リング磁力が一瞬だけ広がります。直後の星屑密集をまとめて吸い込みます。";
  const progress = telemetry.distance / COURSE_LENGTH;
  if (progress < 0.3) return "序盤は星屑のラインを追って操作に慣れます。リング中央をまっすぐ狙いましょう。";
  if (progress < 0.7) return "中盤はリング直後が稼ぎどころです。影の横を切って連鎖を伸ばします。";
  return telemetry.combo > 18
    ? "後半の高速区間です。連鎖を守りながら、リングと影のすき間だけを抜けます。"
    : "後半は速度が上がります。星屑よりリング優先で、危ない影は無理せず避けます。";
}

export default App;
