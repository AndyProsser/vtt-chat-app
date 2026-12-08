import { Tooltip } from '@radix-ui/themes';

/** A banner button: a short word, with the longer meaning in its tooltip. */
export function NoticeButton({
  tip,
  onClick,
  children,
}: {
  tip: string;
  onClick: () => void;
  children: string;
}) {
  return (
    <Tooltip content={tip}>
      <button type="button" className="vtt-pill" onClick={onClick}>
        {children}
      </button>
    </Tooltip>
  );
}
