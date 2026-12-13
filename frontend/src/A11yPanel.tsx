// ─── Panel "Accesibilidad e idioma" ──────────────────────────────────────────
// Todas las opciones de accesibilidad juntas: se abre desde el header (y
// desde la tuerca del tablero, que deja un acceso directo al tema).
import React, { useId } from 'react';
import { Accessibility, Keyboard } from 'lucide-react';
import { Modal } from './ui';
import { BOARD_THEMES, useBoardTheme } from './boardThemes';
import { a11yPanelOpen, useAnnounceDetail, useContrastMode, useCvdMode, useFontScale } from './a11yPrefs';
import { shortcutsOpen } from './boardControl';

/** Grupo de opciones excluyentes con radios nativos (flechas para elegir). */
function RadioGroup<T extends string>({ legend, name, value, options, onChange, hint }: {
  legend: string; name: string; value: T; hint?: string;
  options: { value: T; label: string }[]; onChange: (v: T) => void;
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
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {hint && <p id={hintId} className="a11y-field__hint">{hint}</p>}
    </fieldset>
  );
}

/** Colores del tablero (antes vivía solo en la tuerca). */
export const BoardThemePicker: React.FC = () => {
  const [theme, setTheme] = useBoardTheme();
  return (
    <fieldset className="theme-picker">
      <legend className="theme-picker__legend">Tablero</legend>
      <div className="theme-picker__grid">
        {BOARD_THEMES.map(t => (
          <label key={t.id} className={`theme-picker__option${t.id === theme.id ? ' theme-picker__option--active' : ''}`}>
            <input type="radio" name="board-theme" className="sr-only" value={t.id}
              checked={t.id === theme.id} onChange={() => setTheme(t.id)} />
            <span className="theme-picker__swatch" aria-hidden="true">
              <span style={{ background: t.light }} /><span style={{ background: t.dark }} />
              <span style={{ background: t.dark }} /><span style={{ background: t.light }} />
            </span>
            <span className="theme-picker__name">{t.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
};

/** Botón del header que abre el panel. */
export const A11yButton: React.FC = () => {
  const [open, setOpen] = a11yPanelOpen.use();
  return (
    <button className="btn-icon btn-icon--header" onClick={() => setOpen(true)}
      aria-label="Accesibilidad e idioma" title="Accesibilidad e idioma" aria-haspopup="dialog" aria-expanded={open}>
      <Accessibility size={18} aria-hidden="true" />
    </button>
  );
};

const A11yPanel: React.FC = () => {
  const [open, setOpen] = a11yPanelOpen.use();
  const [detail, setDetail] = useAnnounceDetail();
  const [cvd, setCvd] = useCvdMode();
  const [contrast, setContrast] = useContrastMode();
  const [scale, setScale] = useFontScale();
  if (!open) return null;
  return (
    <Modal title="Accesibilidad e idioma" onClose={() => setOpen(false)} className="a11y-panel">
      <RadioGroup legend="Detalle de los anuncios" name="announce-detail" value={detail} onChange={setDetail}
        options={[{ value: 'brief', label: 'Breve' }, { value: 'full', label: 'Completo' }]}
        hint="Breve: solo la jugada. Completo: jugada, captura, jaque y la reacción del coach." />
      <RadioGroup legend="Alto contraste" name="contrast-mode" value={contrast} onChange={setContrast}
        options={[
          { value: 'auto', label: 'Como el sistema' },
          { value: 'more', label: 'Activado' },
          { value: 'normal', label: 'Desactivado' },
        ]}
        hint="Texto blanco puro, bordes visibles y el tablero de alto contraste." />
      <RadioGroup legend="Tamaño del texto" name="font-scale" value={scale} onChange={setScale}
        options={[
          { value: '100', label: '100 %' },
          { value: '115', label: '115 %' },
          { value: '130', label: '130 %' },
        ]} />
      <RadioGroup legend="Colores para daltonismo" name="cvd-mode" value={cvd} onChange={setCvd}
        options={[
          { value: 'none', label: 'Normal' },
          { value: 'protan-deutan', label: 'Protanopía o deuteranopía (azul y naranja)' },
          { value: 'tritan', label: 'Tritanopía (turquesa y rosa)' },
        ]}
        hint="Cambia los colores de las flechas, la clasificación de las jugadas y el ánimo del coach. Las amenazas siempre van con línea cortada y las jugadas con su símbolo." />
      <BoardThemePicker />
      <button type="button" className="btn-secondary a11y-panel__shortcuts"
        onClick={() => { setOpen(false); shortcutsOpen.set(true); }}>
        <Keyboard size={14} aria-hidden="true" /> Ver los atajos de teclado
      </button>
    </Modal>
  );
};

export default A11yPanel;
