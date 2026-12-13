// ─── Inicio ───────────────────────────────────────────────────────────────────
// Tres caminos claros (jugar contra un coach, aprender aperturas, desafiar a
// un amigo) y lo que da ganas de volver: racha, desafío del día, ELO
// estimado, historial y progreso por apertura.

import React, { useMemo, useState } from 'react';
import {
  Swords, BookOpen, Users, ShieldAlert, Microscope, Flame, Target, Trophy,
  CheckCircle2, Play, ChevronRight, TrendingUp,
} from 'lucide-react';
import type { Color } from './api';
import { COACH_LIST, coachInfo, type CoachId } from './coaches';
import { DIFFICULTY_LABELS } from './levels';
import { OPENINGS } from './openings';
import {
  useProgress, streakOf, dailyChallenge, MIN_STREAK_MOVES, suggestedLevel, openingMastery, LEVEL_RATING,
  type GameRecord,
} from './progress';

export interface PlaySetup {
  coachId: CoachId;
  level: number;
  color: Color | 'random';
}

interface Props {
  coachId: string;
  onCoachChange: (id: CoachId) => void;
  onPlay: (setup: PlaySetup) => void;
  /** Partida contra la PC a medio jugar. */
  resumable: { coachId: string; moves: number; level: number } | null;
  onResume: () => void;
  onOpenings: () => void;
  onOnline: () => void;
  onProphylaxis: () => void;
  onAnalysis: () => void;
  onReviewGame: (g: GameRecord) => void;
}

/** Jugadas tuyas de cada apertura (índices de ply): 0, 2, 4… con blancas. */
const myPlies = (side: Color, n: number) =>
  Array.from({ length: n }, (_, i) => i).filter(i => (i % 2 === 0) === (side === 'w'));

const RESULT_TEXT = { win: 'Victoria', loss: 'Derrota', draw: 'Tablas' } as const;

function relativeDate(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return 'hoy';
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} días`;
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
}

const Home: React.FC<Props> = ({
  coachId, onCoachChange, onPlay, resumable, onResume, onOpenings, onOnline, onProphylaxis, onAnalysis, onReviewGame,
}) => {
  const progress = useProgress();
  const streak = streakOf(progress);
  const challenge = dailyChallenge(progress);
  const [level, setLevel] = useState(() => suggestedLevel(progress.rating));
  const [color, setColor] = useState<Color | 'random'>('w');
  const coach = coachInfo(coachId);

  const openingRows = useMemo(() => OPENINGS.map(o => ({
    o, ...openingMastery(progress, o.id, myPlies(o.side, o.moves.length)),
  })), [progress]);
  const startedOpenings = openingRows.filter(r => r.done > 0).sort((a, b) => b.done / b.total - a.done / a.total);

  const record = useMemo(() => {
    const r = { win: 0, loss: 0, draw: 0 };
    for (const g of progress.games) r[g.result]++;
    return r;
  }, [progress.games]);

  const doChallenge = () => {
    if (challenge.action === 'openings') onOpenings();
    else if (challenge.action === 'prophylaxis') onProphylaxis();
    else onPlay({ coachId: challenge.coachId ?? coach.id, level: challenge.level ?? level, color: 'random' });
  };

  return (
    <div className="home">
      {/* ─── Estado: racha, desafío, ELO ─── */}
      <section className="home-stats" aria-label="Tu progreso">
        <div className={`stat-card${streak.days > 0 ? ' stat-card--hot' : ''}`}>
          <Flame size={20} aria-hidden="true" className="stat-card__icon" />
          <div>
            <p className="stat-card__value">{streak.days} {streak.days === 1 ? 'día' : 'días'}</p>
            <p className="stat-card__label">
              {streak.activeToday ? 'Racha: hoy ya sumaste' : streak.days > 0 ? 'Racha: sumá hoy para no perderla' : 'Empezá tu racha hoy'}
            </p>
            <p className="stat-card__label stat-card__label--hint">
              Suman: una partida de {MIN_STREAK_MOVES}+ jugadas, una línea de apertura completa o un ejercicio de profilaxis.
            </p>
          </div>
        </div>
        <div className="stat-card">
          <TrendingUp size={20} aria-hidden="true" className="stat-card__icon" />
          <div>
            <p className="stat-card__value">{progress.rating}</p>
            <p className="stat-card__label">
              ELO estimado{progress.ratedGames < 5 ? ` (provisional, ${progress.ratedGames}/5 partidas)` : ` · máximo ${progress.peak}`}
            </p>
          </div>
        </div>
        <div className={`stat-card stat-card--challenge${challenge.done ? ' stat-card--done' : ''}`}>
          {challenge.done
            ? <CheckCircle2 size={20} aria-hidden="true" className="stat-card__icon" />
            : <Target size={20} aria-hidden="true" className="stat-card__icon" />}
          <div className="stat-card__body">
            <p className="stat-card__kicker">Desafío del día{challenge.progress && !challenge.done ? ` · ${challenge.progress}` : ''}</p>
            <p className="stat-card__value stat-card__value--sm">{challenge.title}</p>
            <p className="stat-card__label">{challenge.done ? '¡Cumplido! Mañana hay otro.' : challenge.detail}</p>
          </div>
          {!challenge.done && (
            <button className="btn-secondary stat-card__action" onClick={doChallenge}>
              Ir <ChevronRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {resumable && (
        <button className="resume-banner" onClick={onResume}>
          <img className="coach-avatar" src={coachInfo(resumable.coachId).avatar} alt="" aria-hidden="true" />
          <span className="resume-banner__text">
            <strong>Continuar partida</strong>
            <span>contra {coachInfo(resumable.coachId).label} · {DIFFICULTY_LABELS[resumable.level]} · {resumable.moves} jugadas</span>
          </span>
          <Play size={18} aria-hidden="true" />
        </button>
      )}

      {/* ─── Los tres caminos ─── */}
      <section className="home-paths" aria-label="¿Qué querés hacer?">
        <div className="path-card path-card--main">
          <h2 className="path-card__title"><Swords size={18} aria-hidden="true" /> Jugar contra un coach</h2>
          <p className="path-card__text">Elegí rival: cada uno juega con su estilo y te explica la partida.</p>
          <div className="coach-grid" role="radiogroup" aria-label="Rival">
            {COACH_LIST.map(c => (
              <button key={c.id} role="radio" aria-checked={c.id === coach.id}
                className={`coach-pick${c.id === coach.id ? ' coach-pick--active' : ''}`}
                onClick={() => onCoachChange(c.id)}>
                <img className="coach-pick__avatar" src={c.avatar} alt="" aria-hidden="true" />
                <span className="coach-pick__name">{c.label}</span>
                <span className="coach-pick__blurb">{c.blurb}</span>
              </button>
            ))}
          </div>
          <div className="play-setup">
            <label className="play-setup__level">
              <span>Nivel: <strong>{DIFFICULTY_LABELS[level]}</strong> <span className="play-setup__elo">(~{LEVEL_RATING[level]})</span></span>
              <input type="range" min={1} max={8} step={1} value={level}
                onChange={e => setLevel(parseInt(e.target.value, 10))}
                className="vs-computer-panel__slider" aria-label={`Nivel: ${DIFFICULTY_LABELS[level]}`} />
            </label>
            <div className="color-picker" role="radiogroup" aria-label="Color con el que jugás">
              {(['w', 'random', 'b'] as const).map(c => (
                <button key={c} role="radio" aria-checked={color === c}
                  className={`color-picker__option${color === c ? ' color-picker__option--active' : ''}`}
                  onClick={() => setColor(c)}>
                  {c !== 'random' && <span className={`color-picker__swatch color-picker__swatch--${c}`} aria-hidden="true" />}
                  {c === 'w' ? 'Blancas' : c === 'b' ? 'Negras' : 'Al azar'}
                </button>
              ))}
            </div>
            <button className="btn-primary play-setup__go" onClick={() => onPlay({ coachId: coach.id, level, color })}>
              <Play size={16} aria-hidden="true" /> Jugar contra {coach.label}
            </button>
          </div>
        </div>

        <button className="path-card path-card--link" onClick={onOpenings}>
          <h2 className="path-card__title"><BookOpen size={18} aria-hidden="true" /> Aprender aperturas</h2>
          <p className="path-card__text">Seguí las líneas principales jugada por jugada y practicalas de memoria.</p>
          {startedOpenings.length > 0 ? (
            <ul className="mastery-list">
              {startedOpenings.slice(0, 3).map(({ o, done, total }) => (
                <li key={o.id} className="mastery-row">
                  <span className="mastery-row__name">{o.name.replace(/^(Apertura|Defensa) /, '')}</span>
                  <span className="mastery-bar" aria-hidden="true"><span style={{ width: `${(done / total) * 100}%` }} /></span>
                  <span className="mastery-row__count">{done}/{total}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="path-card__hint">{OPENINGS.length} aperturas para blancas y negras.</p>
          )}
          <span className="path-card__cta">Empezar <ChevronRight size={14} aria-hidden="true" /></span>
        </button>

        <button className="path-card path-card--link" onClick={onOnline}>
          <h2 className="path-card__title"><Users size={18} aria-hidden="true" /> Desafiar a un amigo</h2>
          <p className="path-card__text">Creá una partida y pasale el link. Al terminar, la revisan juntos con el coach.</p>
          <span className="path-card__cta">Crear partida <ChevronRight size={14} aria-hidden="true" /></span>
        </button>
      </section>

      {/* ─── Herramientas ─── */}
      <section className="home-tools" aria-label="Más herramientas">
        <button className="tool-link" onClick={onProphylaxis}>
          <ShieldAlert size={16} aria-hidden="true" />
          <span><strong>Profilaxis</strong><span>Entrená a pensar en la jugada del rival</span></span>
        </button>
        <button className="tool-link" onClick={onAnalysis}>
          <Microscope size={16} aria-hidden="true" />
          <span><strong>Análisis libre</strong><span>Tablero con motor, flechas y coach</span></span>
        </button>
      </section>

      {/* ─── Historial ─── */}
      <section className="home-history" aria-label="Tus partidas">
        <h2 className="home-section-title">
          <Trophy size={16} aria-hidden="true" /> Tus partidas
          {progress.games.length > 0 && (
            <span className="home-section-title__meta">{record.win} G · {record.draw} T · {record.loss} P</span>
          )}
        </h2>
        {progress.games.length === 0 ? (
          <p className="panel-empty">Todavía no terminaste ninguna partida. Las que juegues contra un coach quedan acá para revisarlas.</p>
        ) : (
          <ul className="history-list">
            {progress.games.slice(0, 8).map(g => {
              const c = coachInfo(g.coachId);
              return (
                <li key={g.id} className={`history-row history-row--${g.result}`}>
                  <img className="coach-avatar coach-avatar--sm" src={c.avatar} alt="" aria-hidden="true" />
                  <span className="history-row__main">
                    <span className="history-row__result">{RESULT_TEXT[g.result]}</span>
                    <span className="history-row__meta">
                      vs {c.label} · {DIFFICULTY_LABELS[g.level]} · {g.playerColor === 'w' ? 'blancas' : 'negras'} · {relativeDate(g.date)}
                    </span>
                  </span>
                  {g.rated && (
                    <span className={`history-row__elo${g.ratingDelta >= 0 ? ' history-row__elo--up' : ''}`}>
                      {g.ratingDelta >= 0 ? '+' : ''}{g.ratingDelta}
                    </span>
                  )}
                  <button className="btn-icon" onClick={() => onReviewGame(g)}
                    aria-label={`Revisar la partida contra ${c.label}`} title="Revisar">
                    <Microscope size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

export default Home;
