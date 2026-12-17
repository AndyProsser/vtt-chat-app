import type { LoreStage } from '@vtt-chat-app/shared';

export const LORE_STAGE_LABELS: Record<LoreStage, string> = {
  notes: 'Notes',
  memory: 'Memory',
  handouts: 'Handouts',
  loot: 'Loot',
};

/** The stages of the review that have something waiting, each with how many, and the one being looked at. */
export function LoreStepper({
  stages,
  current,
  onSelect,
}: {
  stages: readonly { stage: LoreStage; count: number }[];
  current: LoreStage;
  onSelect: (stage: LoreStage) => void;
}) {
  return (
    <div className="lore-stepper" role="tablist" aria-label="Review stages">
      {stages.map(({ stage, count }) => (
        <button
          key={stage}
          type="button"
          role="tab"
          aria-selected={stage === current}
          aria-label={`${LORE_STAGE_LABELS[stage]}, ${count} waiting`}
          className="lore-step"
          onClick={() => onSelect(stage)}
        >
          {LORE_STAGE_LABELS[stage]}
          <span className="lore-step-count">{count}</span>
        </button>
      ))}
    </div>
  );
}
