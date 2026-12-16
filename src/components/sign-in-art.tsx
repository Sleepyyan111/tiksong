// The static wave drawing follows the desktop sign-in illustration.
const waves = Array.from({ length: 42 }, (_, i) => {
  const k = i / 41;
  return `M-3 ${580 - 180 * k} C240 ${260 + 540 * k} 370 ${720 - 330 * k} 570 ${490 + 80 * k}
    S870 ${740 - 360 * k} 1003 ${420 + 200 * k}`;
});

export function SignInArt() {
  return (
    <div className="nova-signin-art" aria-hidden="true">
      <svg className="nova-waves" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        <defs>
          <linearGradient id="wave-fade">
            <stop stopColor="currentColor" stopOpacity=".44" />
            <stop offset=".43" stopColor="currentColor" stopOpacity="0" />
            <stop offset=".57" stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".58" />
          </linearGradient>
        </defs>
        {waves.map((path, i) => <path key={i} d={path} fill="none" stroke="url(#wave-fade)" strokeWidth=".85" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <div className="nova-art-identity">
        <img src="/brand/prism.svg" width="216" height="216" alt="" />
        <span>Nova</span>
      </div>
    </div>
  );
}
