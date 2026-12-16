import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

// Outline icons for the guest app, drawn like the redesign canvas: 24x24 grid, round caps.
type IconProps = { color?: ColorValue; size?: number; strokeWidth?: number };

function Base({
  color = '#15191C',
  size = 24,
  strokeWidth = 1.8,
  children,
}: IconProps & { children: React.ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  );
}

const SPARKLE = 'M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4z';

export const Icon = {
  Search: (p: IconProps) => (
    <Base {...p}>
      <Circle cx={11} cy={11} r={7} />
      <Path d="m20 20-3.5-3.5" />
    </Base>
  ),
  Trips: (p: IconProps) => (
    <Base {...p}>
      <Rect x={3} y={7} width={18} height={13} rx={2} />
      <Path d="M8 7V5h8v2M3 12h18" />
    </Base>
  ),
  Sparkle: (p: IconProps) => (
    <Base {...p}>
      <Path d={SPARKLE} />
      <Path d="M18 15l.8 2 2 .8-2 .7-.8 2-.7-2-2-.7 2-.8z" />
    </Base>
  ),
  Person: (p: IconProps) => (
    <Base {...p}>
      <Circle cx={12} cy={8} r={4} />
      <Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </Base>
  ),
  Sliders: (p: IconProps) => (
    <Base {...p}>
      <Path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <Circle cx={16} cy={7} r={2} />
      <Circle cx={10} cy={17} r={2} />
    </Base>
  ),
  Heart: ({ fill = 'none', ...p }: IconProps & { fill?: string }) => (
    <Svg
      width={p.size ?? 24}
      height={p.size ?? 24}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={p.color ?? '#15191C'}
      strokeWidth={p.strokeWidth ?? 1.8}
      strokeLinejoin="round"
    >
      <Path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </Svg>
  ),
  Back: (p: IconProps) => (
    <Base strokeWidth={2.2} {...p}>
      <Path d="m15 6-6 6 6 6" />
    </Base>
  ),
  Forward: (p: IconProps) => (
    <Base strokeWidth={2.2} {...p}>
      <Path d="m9 6 6 6-6 6" />
    </Base>
  ),
  Close: (p: IconProps) => (
    <Base strokeWidth={2.2} {...p}>
      <Path d="M6 6l12 12M18 6 6 18" />
    </Base>
  ),
  Share: (p: IconProps) => (
    <Base {...p}>
      <Path d="M12 15V3M7 8l5-5 5 5M5 13v7h14v-7" />
    </Base>
  ),
  Check: (p: IconProps) => (
    <Base strokeWidth={2} {...p}>
      <Path d="M5 12l5 5L20 7" />
    </Base>
  ),
  Info: (p: IconProps) => (
    <Base strokeWidth={2} {...p}>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 8v5M12 16.5v.5" />
    </Base>
  ),
  Send: (p: IconProps) => (
    <Base strokeWidth={2.2} {...p}>
      <Path d="M12 19V5M5 12l7-7 7 7" />
    </Base>
  ),
  Key: (p: IconProps) => (
    <Base {...p}>
      <Path d="M5 15a4 4 0 1 1 3.9-5H21v3h-2v2h-3v-2H8.9A4 4 0 0 1 5 15z" />
    </Base>
  ),
  Lock: ({ open = false, ...p }: IconProps & { open?: boolean }) => (
    <Base strokeWidth={2} {...p}>
      <Rect x={5} y={11} width={14} height={10} rx={2} />
      <Path d={open ? 'M8 11V7a4 4 0 0 1 7.7-1.5' : 'M8 11V7a4 4 0 0 1 8 0v4'} />
    </Base>
  ),
  Bulb: (p: IconProps) => (
    <Base {...p}>
      <Path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" />
    </Base>
  ),
  Curtain: (p: IconProps) => (
    <Base {...p}>
      <Path d="M3 4h18M5 4v16M19 4v16M5 4c2 4 2 12 0 16M19 4c-2 4-2 12 0 16" />
    </Base>
  ),
  Speaker: (p: IconProps) => (
    <Base {...p}>
      <Path d="M9 18V6l11-2v12" />
      <Circle cx={6} cy={18} r={3} />
      <Circle cx={17} cy={16} r={3} />
    </Base>
  ),
  Snow: (p: IconProps) => (
    <Base {...p}>
      <Path d="M12 2v20M4.9 6.5l14.2 11M4.9 17.5l14.2-11" />
    </Base>
  ),
  Sun: (p: IconProps) => (
    <Base {...p}>
      <Circle cx={12} cy={12} r={4} />
      <Path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Base>
  ),
  Moon: (p: IconProps) => (
    <Base {...p}>
      <Path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </Base>
  ),
  Target: (p: IconProps) => (
    <Base {...p}>
      <Circle cx={12} cy={12} r={8} />
      <Circle cx={12} cy={12} r={3} />
    </Base>
  ),
  Coffee: (p: IconProps) => (
    <Base {...p}>
      <Path d="M5 8h11v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 4h-2M8 3v2M11 3v2" />
    </Base>
  ),
  Receipt: (p: IconProps) => (
    <Base {...p}>
      <Path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />
    </Base>
  ),
  Exit: (p: IconProps) => (
    <Base {...p}>
      <Path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" />
    </Base>
  ),
};
