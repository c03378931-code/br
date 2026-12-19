import type { CSSProperties } from 'react';
import { Snowflake } from 'lucide-react';

const FLAKE_COUNT = 30;

/** Decorative snowfall for the seasonal public site; hidden for reduced-motion users. */
export function HolidaySnowfall() {
  return (
    <div className="holiday-snowfall" aria-hidden="true">
      {Array.from({ length: FLAKE_COUNT }, (_, index) => {
        const x = (index * 37 + 9) % 100;
        const duration = 13 + (index % 8) * 2.4;
        const delay = -((index * 1.73) % duration);
        const drift = ((index % 7) - 3) * 17;
        const size = 8 + (index % 4) * 2;
        const opacity = 0.2 + (index % 5) * 0.07;
        const style = {
          left: `${x}%`,
          fontSize: `${size}px`,
          opacity,
          animationDelay: `${delay}s`,
          animationDuration: `${duration}s`,
          '--flake-drift': `${drift}px`,
          '--flake-sway': `${drift * -0.35}px`,
        } as CSSProperties;
        return <Snowflake key={index} className="holiday-flake" style={style} />;
      })}
    </div>
  );
}
