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
};
