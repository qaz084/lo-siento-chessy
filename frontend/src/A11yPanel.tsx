// ─── Panel "Accesibilidad e idioma" ──────────────────────────────────────────
// Todas las opciones de accesibilidad juntas: se abre desde el header (y
// desde la tuerca del tablero, que deja un acceso directo al tema).
import React, { useId } from 'react';
import { Accessibility, Keyboard, Languages } from 'lucide-react';
import { Modal } from './ui';
import { BOARD_THEMES, useBoardTheme } from './boardThemes';
import { a11yPanelOpen, useAnnounceDetail, useContrastMode, useCvdMode, useFontScale } from './a11yPrefs';
import { shortcutsOpen } from './boardControl';
import { LANGS, LANG_NAME, LOCALE, useLang, useT } from './i18n';
import { speech, useAutoRead, useCoachVoice } from './speech';
import { useMediaQuery } from './layout';

/** Header angosto (celular): el idioma se muestra con su código (ES, EN, PT). */
const NARROW_HEADER = '(max-width: 859px) and (orientation: portrait), (max-width: 639px)';

/** Grupo de opciones excluyentes con radios nativos (flechas para elegir). */
function RadioGroup<T extends string>({ legend, name, value, options, onChange, hint }: {
  legend: string; name: string; value: T; hint?: string;
  options: { value: T; label: string; lang?: string }[]; onChange: (v: T) => void;
}) {
  const hintId = useId();
  return (
    <fieldset className="a11y-field" aria-describedby={hint ? hintId : undefined}>
      <legend className="a11y-field__legend">{legend}</legend>
      <div className="a11y-field__options">
        {options.map(o => (
          <label key={o.value} className={`a11y-option${o.value === value ? ' a11y-option--active' : ''}`}>
            <input type="radio" name={name} value={o.value} checked={o.value === value}
              onChange={() => onChange(o.value)} />
            <span lang={o.lang}>{o.label}</span>
          </label>
        ))}
      </div>
      {hint && <p id={hintId} className="a11y-field__hint">{hint}</p>}
    </fieldset>
  );
}

/** Interruptor accesible: un checkbox nativo con role=switch (Espacio lo cambia). */
const Switch: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }> = ({ label, checked, onChange, hint }) => {
  const hintId = useId();
  return (
    <div className="a11y-switch">
      <label className={`a11y-option${checked ? ' a11y-option--active' : ''}`}>
        <input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)}
          aria-describedby={hint ? hintId : undefined} />
        <span>{label}</span>
      </label>
      {hint && <p id={hintId} className="a11y-field__hint">{hint}</p>}
    </div>
  );
};

/** Voz del coach (texto a voz). Si el navegador no puede hablar, no se muestra. */
const VoiceSettings: React.FC = () => {
  const [voice, setVoice] = useCoachVoice();
  const [auto, setAuto] = useAutoRead();
  const [detail] = useAnnounceDetail();
  const { t } = useT();
  if (!speech.supported) return null;
  const on = voice === 'on';
  return (
    <fieldset className="a11y-field">
      <legend className="a11y-field__legend">{t('a11y.panel.voice')}</legend>
      <Switch label={t('a11y.panel.voiceOn')} checked={on} onChange={v => setVoice(v ? 'on' : 'off')}
        hint={t('a11y.panel.voiceHint')} />
      {on && (
        <Switch label={t('a11y.panel.autoRead')} checked={auto === 'on'} onChange={v => setAuto(v ? 'on' : 'off')}
          hint={t('a11y.panel.autoReadHint')} />
      )}
      {/* Con anuncios completos el lector de pantalla ya lee la reacción: ofrecer no duplicarla */}
      {on && auto === 'on' && detail === 'full' && (
        <div className="a11y-voice-clash" role="note">
          <p className="a11y-field__hint">{t('a11y.panel.autoReadClash')}</p>
          <button type="button" className="btn-secondary" onClick={() => setAuto('off')}>{t('a11y.panel.autoReadOff')}</button>
        </div>
      )}
    </fieldset>
  );
};

/** Colores del tablero (antes vivía solo en la tuerca). */
export const BoardThemePicker: React.FC = () => {
  const [theme, setTheme] = useBoardTheme();
  const { t } = useT();
  return (
    <fieldset className="theme-picker">
      <legend className="theme-picker__legend">{t('a11y.panel.board')}</legend>
      <div className="theme-picker__grid">
        {BOARD_THEMES.map(th => (
          <label key={th.id} className={`theme-picker__option${th.id === theme.id ? ' theme-picker__option--active' : ''}`}>
            <input type="radio" name="board-theme" className="sr-only" value={th.id}
              checked={th.id === theme.id} onChange={() => setTheme(th.id)} />
            <span className="theme-picker__swatch" aria-hidden="true">
              <span style={{ background: th.light }} /><span style={{ background: th.dark }} />
              <span style={{ background: th.dark }} /><span style={{ background: th.light }} />
            </span>
            <span className="theme-picker__name">{t(`board.themes.${th.id}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
};

/** Botón del header que abre el panel. */
export const A11yButton: React.FC = () => {
  const [open, setOpen] = a11yPanelOpen.use();
  const { t } = useT();
  return (
    <button className="btn-icon btn-icon--header" onClick={() => setOpen(true)}
      aria-label={t('a11y.panel.title')} title={t('a11y.panel.title')} aria-haspopup="dialog" aria-expanded={open}>
      <Accessibility size={18} aria-hidden="true" />
    </button>
  );
};

/** Selector de idioma del header: un <select> nativo, cada idioma en su idioma. */
export const LanguageSelect: React.FC = () => {
  const [l, setLang] = useLang();
  const { t } = useT();
  const id = useId();
  const narrow = useMediaQuery(NARROW_HEADER);
  return (
    <div className="lang-select">
      <label htmlFor={id} className="lang-select__label" title={t('a11y.panel.language')}>
        <Languages size={16} aria-hidden="true" />
        <span className="sr-only">{t('a11y.panel.language')}</span>
      </label>
      <select id={id} className="lang-select__field" value={l} onChange={e => setLang(e.target.value as typeof l)}>
        {LANGS.map(x => (
          <option key={x} value={x} lang={LOCALE[x]} title={LANG_NAME[x]}>{narrow ? x.toUpperCase() : LANG_NAME[x]}</option>
        ))}
      </select>
    </div>
  );
};

const A11yPanel: React.FC = () => {
  const [open, setOpen] = a11yPanelOpen.use();
  const [detail, setDetail] = useAnnounceDetail();
  const [cvd, setCvd] = useCvdMode();
  const [contrast, setContrast] = useContrastMode();
  const [scale, setScale] = useFontScale();
  const [l, setLang] = useLang();
  const { t } = useT();
  if (!open) return null;
  return (
    <Modal title={t('a11y.panel.title')} onClose={() => setOpen(false)} className="a11y-panel">
      <RadioGroup legend={t('a11y.panel.language')} name="lang" value={l} onChange={setLang}
        options={LANGS.map(x => ({ value: x, label: LANG_NAME[x], lang: LOCALE[x] }))}
        hint={t('a11y.panel.languageHint')} />
      <RadioGroup legend={t('a11y.panel.announce')} name="announce-detail" value={detail} onChange={setDetail}
        options={[{ value: 'brief', label: t('a11y.panel.announceBrief') }, { value: 'full', label: t('a11y.panel.announceFull') }]}
        hint={t('a11y.panel.announceHint')} />
      <VoiceSettings />
      <RadioGroup legend={t('a11y.panel.contrast')} name="contrast-mode" value={contrast} onChange={setContrast}
        options={[
          { value: 'auto', label: t('a11y.panel.contrastAuto') },
          { value: 'more', label: t('a11y.panel.contrastOn') },
          { value: 'normal', label: t('a11y.panel.contrastOff') },
        ]}
        hint={t('a11y.panel.contrastHint')} />
      <RadioGroup legend={t('a11y.panel.fontScale')} name="font-scale" value={scale} onChange={setScale}
        options={(['100', '115', '130'] as const).map(v => ({
          value: v, label: new Intl.NumberFormat(LOCALE[l], { style: 'percent' }).format(Number(v) / 100),
        }))} />
      <RadioGroup legend={t('a11y.panel.cvd')} name="cvd-mode" value={cvd} onChange={setCvd}
        options={[
          { value: 'none', label: t('a11y.panel.cvdNone') },
          { value: 'protan-deutan', label: t('a11y.panel.cvdProtanDeutan') },
          { value: 'tritan', label: t('a11y.panel.cvdTritan') },
        ]}
        hint={t('a11y.panel.cvdHint')} />
      <BoardThemePicker />
      <button type="button" className="btn-secondary a11y-panel__shortcuts"
        onClick={() => { setOpen(false); shortcutsOpen.set(true); }}>
        <Keyboard size={14} aria-hidden="true" /> {t('a11y.panel.seeShortcuts')}
      </button>
    </Modal>
  );
};

export default A11yPanel;
