import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  RotateCcw,
  SkipForward,
  X,
} from 'lucide-react';
import {
  ASSISTANT_AVATAR_PATH,
  DEFAULT_ASSISTANT_NAME,
  type InteractiveTourDefinition,
} from '../types/assistant';

interface InteractiveTourOverlayProps {
  tour: InteractiveTourDefinition | null;
  assistantName: string;
  onClose: () => void;
  onComplete: (tour: InteractiveTourDefinition) => void;
  onStepProgress?: (tour: InteractiveTourDefinition, completedSteps: number) => void;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function InteractiveTourOverlay({
  tour,
  assistantName,
  onClose,
  onComplete,
  onStepProgress,
}: InteractiveTourOverlayProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [missingTarget, setMissingTarget] = useState(false);

  const displayName = assistantName.trim() || DEFAULT_ASSISTANT_NAME;

  useEffect(() => {
    setStepIndex(0);
  }, [tour?.id]);

  const currentStep = tour ? tour.steps[stepIndex] || null : null;

  const measureTarget = useCallback(() => {
    if (!currentStep) {
      setTargetRect(null);
      setMissingTarget(false);
      return;
    }

    const el = document.querySelector(currentStep.selector);
    if (!el) {
      setTargetRect(null);
      setMissingTarget(true);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setTargetRect(null);
      setMissingTarget(true);
      return;
    }

    setMissingTarget(false);
    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [currentStep]);

  useEffect(() => {
    if (!currentStep) return;

    const el = document.querySelector(currentStep.selector);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }

    const timer = window.setTimeout(measureTarget, 180);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [currentStep, measureTarget]);

  useEffect(() => {
    if (!tour) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [tour, onClose]);

  if (!tour || !currentStep) return null;

  const totalSteps = tour.steps.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === totalSteps - 1;

  const handleNext = () => {
    onStepProgress?.(tour, stepIndex + 1);
    if (isLast) {
      onComplete(tour);
      return;
    }
    setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
  };

  const handlePrev = () => {
    setStepIndex((i) => Math.max(0, i - 1));
  };

  const handleSkip = () => {
    if (isLast) {
      onClose();
    } else {
      setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
    }
  };

  const handleRestart = () => {
    setStepIndex(0);
  };

  // Compute popover card position cleanly within viewport bounds
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cardWidth = Math.min(390, viewportW - 24);
  const estimatedCardH = 290;

  let cardStyle: React.CSSProperties;
  let arrowPosition: 'top' | 'bottom' | 'left' | 'none' = 'none';

  if (!targetRect || missingTarget || viewportW < 640) {
    // Centered / bottom-docked safe card on mobile or fallback
    cardStyle = {
      left: Math.max(12, Math.round((viewportW - cardWidth) / 2)),
      top: Math.max(16, Math.min(viewportH - estimatedCardH - 16, Math.round((viewportH - estimatedCardH) / 2))),
      width: cardWidth,
    };
  } else {
    const pad = 16;
    const spaceBelow = viewportH - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    const spaceRight = viewportW - (targetRect.left + targetRect.width);

    if (currentStep.placement === 'right' && spaceRight >= cardWidth + pad * 2) {
      cardStyle = {
        left: targetRect.left + targetRect.width + pad,
        top: Math.max(16, Math.min(viewportH - estimatedCardH - 16, targetRect.top)),
        width: cardWidth,
      };
      arrowPosition = 'left';
    } else if (spaceBelow >= estimatedCardH + pad) {
      cardStyle = {
        left: Math.max(
          12,
          Math.min(viewportW - cardWidth - 12, targetRect.left + targetRect.width / 2 - cardWidth / 2)
        ),
        top: targetRect.top + targetRect.height + pad,
        width: cardWidth,
      };
      arrowPosition = 'top';
    } else if (spaceAbove >= estimatedCardH + pad) {
      cardStyle = {
        left: Math.max(
          12,
          Math.min(viewportW - cardWidth - 12, targetRect.left + targetRect.width / 2 - cardWidth / 2)
        ),
        top: Math.max(16, targetRect.top - estimatedCardH - pad),
        width: cardWidth,
      };
      arrowPosition = 'bottom';
    } else {
      cardStyle = {
        left: Math.max(12, Math.round((viewportW - cardWidth) / 2)),
        top: Math.max(16, viewportH - estimatedCardH - 20),
        width: cardWidth,
      };
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Recorrido interactivo: ${tour.title}`}
    >
      {/* Dimmed Backdrop (non-interactive so tour never accidentally triggers real buttons) */}
      <div className="fixed inset-0 bg-slate-950/55 transition-opacity" onClick={onClose} />

      {/* Highlight Ring around Real Target Control */}
      {targetRect && !missingTarget && (
        <div
          aria-hidden="true"
          className="fixed pointer-events-none rounded-lg border-2 border-sky-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] transition-all duration-200"
          style={{
            top: Math.max(4, targetRect.top - 5),
            left: Math.max(4, targetRect.left - 5),
            width: targetRect.width + 10,
            height: targetRect.height + 10,
          }}
        />
      )}

      {/* Guided Step Card */}
      <div
        style={cardStyle}
        className="fixed z-[61] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden transition-all duration-200"
      >
        {/* Subtle visual arrow indicator */}
        {arrowPosition === 'top' && (
          <div className="h-1 bg-gradient-to-r from-[#0F3D6E] via-sky-500 to-[#0F3D6E]" />
        )}
        {arrowPosition === 'left' && (
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#0F3D6E] dark:bg-sky-400" />
        )}

        {/* Header with Official Avatar */}
        <div className="px-4 py-3 bg-[#0F3D6E] dark:bg-slate-950 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full overflow-hidden border border-white/70 bg-white shrink-0">
              <img
                src={ASSISTANT_AVATAR_PATH}
                alt={displayName}
                className="w-full h-full object-cover object-top"
              />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-sky-200 font-semibold truncate">
                {tour.title}
              </div>
              <div className="text-xs font-mono tabular-nums text-white/95">
                Paso {stepIndex + 1} de {totalSteps}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar recorrido"
            className="p-1 text-sky-100 hover:text-white hover:bg-white/10 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Content */}
        <div className="p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {currentStep.title}
          </h3>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {missingTarget ? currentStep.fallbackExplanation : currentStep.description}
          </p>

          {missingTarget && (
            <div className="flex items-start gap-2 px-2.5 py-2 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Este control no está visible en la vista actual (por tamaño de pantalla o estado vacío),
                pero podés continuar con el recorrido sin inconvenientes.
              </span>
            </div>
          )}

          {currentStep.tip && (
            <div className="px-2.5 py-2 rounded-md bg-[#EEF4FA] dark:bg-sky-950/50 border border-[#0F3D6E]/15 dark:border-sky-800 text-[11px] text-[#0F3D6E] dark:text-sky-300">
              <strong>Sugerencia:</strong> {currentStep.tip}
            </div>
          )}

          {/* Step Dots */}
          <div className="flex items-center gap-1 pt-1">
            {tour.steps.map((s, idx) => (
              <div
                key={s.id}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'w-6 bg-[#0F3D6E] dark:bg-sky-400'
                    : idx < stepIndex
                      ? 'w-2 bg-emerald-500'
                      : 'w-2 bg-slate-200 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Controls Footer */}
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={isFirst}
              onClick={handlePrev}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Anterior
            </button>

            <div className="flex items-center gap-1.5">
              {!isLast && (
                <button
                  type="button"
                  onClick={handleSkip}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Omitir
                </button>
              )}

              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] dark:hover:bg-sky-500 rounded-md transition-colors"
              >
                {isLast ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Completar recorrido
                  </>
                ) : (
                  <>
                    Continuar
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
            >
              <RotateCcw className="w-3 h-3" />
              Reiniciar recorrido
            </button>
            <button
              type="button"
              onClick={() => onComplete(tour)}
              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
            >
              <CheckCircle2 className="w-3 h-3" />
              Marcar como completado
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
