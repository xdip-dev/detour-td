/** The T of "DeTour" drawn as a tower: three merlons, a parapet and a shaft standing on the baseline. */
function TowerT() {
  return (
    <svg className="wordmark-tower" viewBox="0 0 26 34" aria-hidden="true">
      <path d="M0 0h6v7H0zm10 0h6v7h-6zm10 0h6v7h-6zM0 7h26v7H0zm8 7h10v20H8z" fill="currentColor" />
    </svg>
  );
}

/** Provisional Detour TD logotype (concept 3): "De", a tower-shaped T, "our", then the TD suffix. */
export function Logo() {
  return (
    <h1 className="brand">
      <span className="sr-only">Detour TD</span>
      <span className="wordmark" aria-hidden="true">De<TowerT />our</span>
      <span className="brand-suffix" aria-hidden="true">TD</span>
    </h1>
  );
}
