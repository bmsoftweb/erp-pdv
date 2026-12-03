import React from 'react';
import { Square, SquareCheckBig } from 'lucide-react';

interface ToggleProps {
  id?: string;
  checked: boolean;
  onChange: (valor: boolean) => void;
  /** Texto do botão; sem ele, mostra "Sim" / "Não" */
  label?: React.ReactNode;
  disabled?: boolean;
  title?: string;
  size?: 'sm' | 'md';
  /** Classes a mais (ex.: altura igual à do campo vizinho) */
  className?: string;
}

/**
 * Sim/não do PDV: botão grande de marcar, fácil de acertar com o dedo no monitor touch (no PDV não se usa a
 * chavinha liga/desliga do padrão dos painéis, pequena demais para o toque). Marcado fica verde.
 */
export const Toggle: React.FC<ToggleProps> = ({
  id,
  checked,
  onChange,
  label,
  disabled,
  title,
  size = 'md',
  className = '',
}) => {
  const Icone = checked ? SquareCheckBig : Square;
  return (
    <button
      type="button"
      id={id}
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!checked)}
      className={`inline-flex items-center gap-2 w-fit rounded-lg border select-none cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        size === 'sm' ? 'min-h-9 px-3 text-xs' : 'min-h-11 px-4 text-sm'
      } ${
        checked
          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 dark:bg-emerald-900/30 dark:border-emerald-600 dark:text-emerald-300'
          : 'bg-white border-stone-300 text-stone-600 hover:bg-stone-50 dark:bg-stone-800 dark:border-stone-600 dark:text-stone-300'
      } shrink-0 ${className}`}
    >
      <Icone size={size === 'sm' ? 18 : 20} className={`shrink-0 ${checked ? 'text-emerald-600' : 'text-stone-400'}`} />
      <span className="font-semibold">{label ?? (checked ? 'Sim' : 'Não')}</span>
    </button>
  );
};
