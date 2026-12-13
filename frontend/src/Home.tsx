// ─── Inicio ───────────────────────────────────────────────────────────────────
// Tres caminos claros (jugar contra un coach, aprender aperturas, desafiar a
// un amigo) y lo que da ganas de volver: racha, desafío del día, ELO
// estimado, historial y progreso por apertura.

import React, { useMemo, useState } from 'react';
import {
  Swords, BookOpen, Users, ShieldAlert, Microscope, ClipboardCheck, Flame, Target, Trophy,
  CheckCircle2, Play, ChevronRight, TrendingUp, Lock, Dumbbell, Puzzle,
} from 'lucide-react';
import type { Color } from './api';
import { formatDate, useT } from './i18n';
type TFn = (k: string, p?: Record<string, string | number>) => string;
import { BOTS, botById, botByLevel, unlockedBots } from './bots';
import { OPENINGS } from './openings';
import { myPliesByKey, RIVAL_LINES } from './openingLines';
import {
  useProgress, streakOf, PUZZLES_FOR_STREAK, dailyChallenge, MIN_STREAK_MOVES, openingMastery, suggestedBot, HINTS_PER_GAME, dueReviews,
  type GameRecord, type GameMode,
} from './progress';

export interface PlaySetup {
  botId: string;
  mode: GameMode;
  color: Color | 'random';
}

interface Props {
  onPlay: (setup: PlaySetup) => void;
  /** Partida contra la PC a medio jugar. */
  resumable: { botId: string; moves: number; mode: GameMode } | null;
  onResume: () => void;
  onOpenings: () => void;
  onOnline: () => void;
  onProphylaxis: () => void;
  onPuzzles: () => void;
  onAnalysis: () => void;
  onReviewGame: (g: GameRecord) => void;
}

function relativeDate(iso: string, t: TFn, locale: string): string {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return t('home.date.today');
  if (days === 1) return t('home.date.yesterday');
  // "hace 3 días", "3 days ago", "há 3 dias"
  if (days < 7) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-days, 'day');
  return formatDate(d, undefined, { day: 'numeric', month: 'short' });
}

const Home: React.FC<Props> = ({
  onPlay, resumable, onResume, onOpenings, onOnline, onProphylaxis, onPuzzles, onAnalysis, onReviewGame,
}) => {
  const { t, locale } = useT();
  const progress = useProgress();
  const streak = streakOf(progress);
  const challenge = dailyChallenge(progress);
  const unlocked = useMemo(() => unlockedBots(progress.beatenBots, progress.rating), [progress.beatenBots, progress.rating]);
  const [botId, setBotId] = useState(() => suggestedBot(progress).id);
  const [mode, setMode] = useState<GameMode>('partida');
  const [color, setColor] = useState<Color | 'random'>('w');
  const bot = botById(botId);

  // Dominio de cada apertura, sumando la principal y las variantes del rival
  const openingRows = useMemo(() => OPENINGS.map(o => ({
    o, ...Object.entries(myPliesByKey(o))
      .map(([k, plies]) => openingMastery(progress, k, plies))
      .reduce((a, b) => ({ done: a.done + b.done, total: a.total + b.total }), { done: 0, total: 0 }),
  })), [progress]);
  const dueCount = useMemo(() => dueReviews(progress).length, [progress]);
  const startedOpenings = openingRows.filter(r => r.done > 0).sort((a, b) => b.done / b.total - a.done / a.total);

  const record = useMemo(() => {
    const r = { win: 0, loss: 0, draw: 0 };
    for (const g of progress.games) r[g.result]++;
    return r;
  }, [progress.games]);

  const doChallenge = () => {
    if (challenge.action === 'openings') onOpenings();
    else if (challenge.action === 'prophylaxis') onProphylaxis();
    else if (challenge.action === 'puzzles') onPuzzles();
    else onPlay({ botId: challenge.botId ?? bot.id, mode: 'partida', color: 'random' });
  };

  return (
    <div className="home">
      {/* ─── Estado: racha, desafío, ELO ─── */}
      <section className="home-stats" aria-label={t('home.progressLabel')}>
        <div className={`stat-card${streak.days > 0 ? ' stat-card--hot' : ''}`}>
          <Flame size={20} aria-hidden="true" className="stat-card__icon" />
          <div>
            <p className="stat-card__value">{t('home.streak.days', { count: streak.days })}</p>
            <p className="stat-card__label">
              {t(streak.activeToday ? 'home.streak.today' : streak.days > 0 ? 'home.streak.keep' : 'home.streak.start')}
            </p>
            <p className="stat-card__label stat-card__label--hint">
              {t('home.streak.hint', { moves: MIN_STREAK_MOVES, puzzles: PUZZLES_FOR_STREAK })}
            </p>
          </div>
        </div>
        <div className="stat-card">
          <TrendingUp size={20} aria-hidden="true" className="stat-card__icon" />
          <div>
            <p className="stat-card__value">{progress.rating}</p>
            <p className="stat-card__label">
              {t('home.elo.label')}{progress.ratedGames < 5 ? t('home.elo.provisional', { count: progress.ratedGames }) : t('home.elo.peak', { peak: String(progress.peak) })}
            </p>
          </div>
        </div>
        <div className={`stat-card stat-card--challenge${challenge.done ? ' stat-card--done' : ''}`}>
          {challenge.done
            ? <CheckCircle2 size={20} aria-hidden="true" className="stat-card__icon" />
            : <Target size={20} aria-hidden="true" className="stat-card__icon" />}
          <div className="stat-card__body">
            <p className="stat-card__kicker">{t('home.challenge.kicker')}{challenge.progress && !challenge.done ? ` · ${challenge.progress}` : ''}</p>
            <p className="stat-card__value stat-card__value--sm">{challenge.title}</p>
            <p className="stat-card__label">{challenge.done ? t('home.challenge.done') : challenge.detail}</p>
          </div>
          {!challenge.done && (
            <button className="btn-secondary stat-card__action" onClick={doChallenge}>
              {t('home.challenge.go')} <ChevronRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {resumable && (
        <button className="resume-banner" onClick={onResume}>
          <img className="coach-avatar" src={botById(resumable.botId).avatar} alt="" aria-hidden="true" />
          <span className="resume-banner__text">
            <strong>{t('home.resume.title')}</strong>
            <span>{t('home.resume.detail', { name: botById(resumable.botId).name, mode: t(`play.mode.${resumable.mode === 'partida' ? 'partida' : 'entrenamiento'}`), count: resumable.moves })}</span>
          </span>
          <Play size={18} aria-hidden="true" />
        </button>
      )}

      {/* ─── Los tres caminos ─── */}
      <section className="home-paths" aria-label={t('home.paths')}>
        <div className="path-card path-card--main">
          <h2 className="path-card__title"><Swords size={18} aria-hidden="true" /> {t('home.vsComputer.title')}</h2>
          <p className="path-card__text">{t('home.vsComputer.text')}</p>
          <div className="bot-ladder" role="radiogroup" aria-label={t('home.rival')}>
            {BOTS.map(b => {
              const open = unlocked.has(b.id);
              const beaten = progress.beatenBots.includes(b.id);
              return (
                <div key={b.id}>
                  <button role="radio" aria-checked={b.id === bot.id} disabled={!open}
                    className={`bot-pick${b.id === bot.id ? ' bot-pick--active' : ''}${open ? '' : ' bot-pick--locked'}`}
                    onClick={() => setBotId(b.id)}
                    title={open ? b.blurb : t('home.unlockHint', { name: BOTS[BOTS.indexOf(b) - 1]?.name ?? '' })}>
                    <img className="bot-pick__avatar" src={b.avatar} alt="" aria-hidden="true" />
                    <span className="bot-pick__name">{b.name}</span>
                    <span className="bot-pick__elo">{open ? `~${b.elo}` : <Lock size={11} aria-label={t('home.locked')} />}</span>
                    {beaten && <CheckCircle2 size={13} className="bot-pick__beaten" aria-label={t('home.beaten')} />}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="rival-card rival-card--home">
            <img className="rival-card__avatar" src={bot.avatar} alt="" aria-hidden="true" />
            <div className="rival-card__text">
              <p className="rival-card__name">{bot.name} <span className="rival-card__elo">~{bot.elo}</span></p>
              <p className="rival-card__quote">“{bot.quote}”</p>
              <p className="rival-card__blurb">{bot.blurb}</p>
            </div>
          </div>
          <div className="play-setup">
            <div className="mode-switch mode-switch--game" role="radiogroup" aria-label={t('play.modeLabel')}>
              <button role="radio" aria-checked={mode === 'partida'}
                className={`mode-switch__option${mode === 'partida' ? ' mode-switch__option--active' : ''}`}
                onClick={() => setMode('partida')}>
                <Trophy size={13} aria-hidden="true" /> {t('play.mode.partida')}
              </button>
              <button role="radio" aria-checked={mode === 'entrenamiento'}
                className={`mode-switch__option${mode === 'entrenamiento' ? ' mode-switch__option--active' : ''}`}
                onClick={() => setMode('entrenamiento')}>
                <Dumbbell size={13} aria-hidden="true" /> {t('play.mode.entrenamiento')}
              </button>
            </div>
            <p className="play-setup__mode-hint">
              {mode === 'partida'
                ? t('play.modeHint.partida', { hints: HINTS_PER_GAME })
                : t('play.modeHint.entrenamiento')}
            </p>
            <div className="color-picker" role="radiogroup" aria-label={t('play.colorLabel')}>
              {(['w', 'random', 'b'] as const).map(c => (
                <button key={c} role="radio" aria-checked={color === c}
                  className={`color-picker__option${color === c ? ' color-picker__option--active' : ''}`}
                  onClick={() => setColor(c)}>
                  {c !== 'random' && <span className={`color-picker__swatch color-picker__swatch--${c}`} aria-hidden="true" />}
                  {t(`play.color.${c}`)}
                </button>
              ))}
            </div>
            <button className="btn-primary play-setup__go" onClick={() => onPlay({ botId: bot.id, mode, color })}>
              <Play size={16} aria-hidden="true" /> {t('home.playAgainst', { name: bot.name })}
            </button>
          </div>
        </div>

        <button className="path-card path-card--link" onClick={onOpenings}>
          <h2 className="path-card__title"><BookOpen size={18} aria-hidden="true" /> {t('home.openings.title')}</h2>
          <p className="path-card__text">{t('home.openings.text')}</p>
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
            <p className="path-card__hint">
              {t('home.openings.hint', { openings: OPENINGS.length, lines: Object.values(RIVAL_LINES).flat().length })}
            </p>
          )}
          {dueCount > 0 && (
            <p className="path-card__due">
              {t('home.openings.due', { count: dueCount })}
            </p>
          )}
          <span className="path-card__cta">{t('home.start')} <ChevronRight size={14} aria-hidden="true" /></span>
        </button>

        <button className="path-card path-card--link" onClick={onOnline}>
          <h2 className="path-card__title"><Users size={18} aria-hidden="true" /> {t('home.friend.title')}</h2>
          <p className="path-card__text">{t('home.friend.text')}</p>
          <span className="path-card__cta">{t('home.friend.cta')} <ChevronRight size={14} aria-hidden="true" /></span>
        </button>
      </section>

      {/* ─── Herramientas ─── */}
      <section className="home-tools" aria-label={t('home.toolsLabel')}>
        <button className="tool-link" onClick={onPuzzles}>
          <Puzzle size={16} aria-hidden="true" />
          <span>
            <strong>{t('home.tools.puzzles')}{progress.puzzleAttempts > 0 ? ` · ${progress.puzzleRating}` : ''}</strong>
            <span>{t('home.tools.puzzlesText')}</span>
          </span>
        </button>
        <button className="tool-link" onClick={onProphylaxis}>
          <ShieldAlert size={16} aria-hidden="true" />
          <span><strong>{t('home.tools.prophylaxis')}</strong><span>{t('home.tools.prophylaxisText')}</span></span>
        </button>
        <button className="tool-link" onClick={onAnalysis}>
          <Microscope size={16} aria-hidden="true" />
          <span><strong>{t('home.tools.analysis')}</strong><span>{t('home.tools.analysisText')}</span></span>
        </button>
      </section>

      {/* ─── Historial ─── */}
      <section className="home-history" aria-label={t('home.history.title')}>
        <h2 className="home-section-title">
          <Trophy size={16} aria-hidden="true" /> {t('home.history.title')}
          {progress.games.length > 0 && (
            <span className="home-section-title__meta">{t('home.history.record', { win: record.win, draw: record.draw, loss: record.loss })}</span>
          )}
        </h2>
        {progress.games.length === 0 ? (
          <p className="panel-empty">{t('home.history.empty')}</p>
        ) : (
          <ul className="history-list">
            {progress.games.slice(0, 8).map(g => {
              const c = g.botId ? botById(g.botId) : botByLevel(g.level);
              return (
                <li key={g.id} className={`history-row history-row--${g.result}`}>
                  <img className="coach-avatar coach-avatar--sm" src={c.avatar} alt="" aria-hidden="true" />
                  <span className="history-row__main">
                    <span className="history-row__result">{t(`home.result.${g.result}`)}</span>
                    <span className="history-row__meta">
                      {t('home.history.meta', {
                        name: c.name, elo: String(c.elo), when: relativeDate(g.date, t, locale),
                        how: t(g.mode === 'entrenamiento' ? 'home.history.training' : g.playerColor === 'w' ? 'home.history.white' : 'home.history.black'),
                      })}
                    </span>
                  </span>
                  {g.rated && (
                    <span className={`history-row__elo${g.ratingDelta >= 0 ? ' history-row__elo--up' : ''}`}>
                      {g.ratingDelta >= 0 ? '+' : ''}{g.ratingDelta}
                    </span>
                  )}
                  <button className="btn-icon" onClick={() => onReviewGame(g)}
                    aria-label={t('home.history.review', { name: c.name })} title={t('home.history.reviewShort')}>
                    <ClipboardCheck size={16} aria-hidden="true" />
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
