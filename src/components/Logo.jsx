export default function Logo({ variant = 'full', className = '' }) {
  return (
    <div className={`logo logo--${variant} ${className}`}>
      <svg className="logo__mark" viewBox="0 0 64 64" width="40" height="40" aria-hidden="true">
        <path
          d="M20 40c0-9 5.5-15 12-18 6.5 3 12 9 12 18 0 6.6-5.4 12-12 12s-12-5.4-12-12z"
          fill="#1e4d2b"
        />
        <path d="M32 24v26" stroke="#fdf6e3" strokeWidth="2" strokeLinecap="round" />
        <path d="M32 30c3-3 6-3 8-1" stroke="#fdf6e3" strokeWidth="2" strokeLinecap="round" fill="none" />
        <g stroke="#8bc34a" strokeWidth="2.4" strokeLinecap="round">
          <path d="M44 16l3 3" />
          <path d="M48 21l4 1" />
          <path d="M46 12l1 4" />
        </g>
      </svg>
      {variant !== 'icon' && (
        <span className="logo__text">
          <span className="logo__wordmark">
            <span className="logo__dark">Planta</span>
            <span className="logo__light">bem</span>
          </span>
          {variant === 'full' && <span className="logo__tagline">Seu jardineiro de bolso</span>}
        </span>
      )}
    </div>
  )
}
