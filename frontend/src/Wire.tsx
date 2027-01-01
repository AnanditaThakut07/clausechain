/** The thread between two promises. It snaps when one does not hold up the other. */
export function Wire({ broken, live, joins }: { broken?: boolean; live?: boolean; joins?: boolean }) {
  return (
    <span className="wire" aria-hidden="true">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none">
        {broken ? (
          <>
            <path d="M0 14C10 14 17 17 20 33" />
            <path d="M100 14C90 14 83 17 80 33" />
          </>
        ) : (
          <path d="M0 14H100" />
        )}
      </svg>
      {joins && <i className="join" />}
      {broken && <i className="spark" />}
      {live && <i className="pulse" />}
    </span>
  );
}
