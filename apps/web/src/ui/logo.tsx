/** Two people on one line. `plain`: on the ringing bar, which is already yellow. */
export const Logo = ({ plain }: { plain?: boolean }) => (
  <svg aria-hidden="true" width="34" height="28" viewBox="0 0 34 28" className="shrink-0">
    {!plain && <path d="M0 0h34v28H0z" className="fill-signal" />}
    <path d="M6 6h10v7H6zM18 15h10v7H18z" className="fill-on-signal" />
  </svg>
);
