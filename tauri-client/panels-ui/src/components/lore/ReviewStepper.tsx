import type { LoreStage } from '@vtt-chat-app/shared';

const LABELS: Record<LoreStage, string> = {
  notes: 'Notes',
  memory: 'Memory',
  handouts: 'Handouts',
  loot: 'Loot',
};

/** The stages of the review that have something waiting, each with how many, and the one being looked at. */
export function ReviewStepper({
  stages,
  current,
  onSelect,
}: {
  stages: readonly { stage: LoreStage; count: number }[];
  current: LoreStage;
  onSelect: (stage: LoreStage) => void;
}) {
  return (
    <div className="vtt-lore-stepper" role="tablist" aria-label="Review stages">
      {stages.map(({ stage, count }) => (
        <button
          key={stage}
          type="button"
          role="tab"
          aria-selected={stage === current}
          aria-label={`${LABELS[stage]}, ${count} waiting`}
          className="vtt-lore-step"
          onClick={() => onSelect(stage)}
        >
          {LABELS[stage]}
          <span className="vtt-lore-step-count">{count}</span>
        </button>
      ))}
    </div>
  );
}
