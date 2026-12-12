import { View } from 'react-native';

// Small icons drawn with plain views, so the bottom bar needs no icon package.
type IconProps = { color: string; size?: number };

export function SearchIcon({ color, size = 24 }: IconProps) {
  const ring = size * 0.6;
  const handle = size * 0.34;
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          position: 'absolute',
          left: size * 0.08,
          top: size * 0.08,
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: 2.2,
          borderColor: color,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: size * 0.76 - handle / 2,
          top: size * 0.76 - 1.2,
          width: handle,
          height: 2.6,
          borderRadius: 2,
          backgroundColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
}

export function BookingsIcon({ color, size = 24 }: IconProps) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: size * 0.84,
          height: size * 0.76,
          borderRadius: 5,
          borderWidth: 2.2,
          borderColor: color,
          overflow: 'hidden',
        }}
      >
        <View style={{ height: size * 0.22, backgroundColor: color }} />
        <View style={{ flexDirection: 'row', gap: 4, paddingLeft: 4, paddingTop: 3 }}>
          <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: color }} />
          <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: color }} />
        </View>
      </View>
    </View>
  );
}

export function ChatIcon({ color, size = 24 }: IconProps) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: size * 0.9,
          height: size * 0.68,
          borderRadius: 8,
          borderWidth: 2.2,
          borderColor: color,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
        }}
      >
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ width: 3.2, height: 3.2, borderRadius: 2, backgroundColor: color }} />
        ))}
      </View>
    </View>
  );
}

export function PersonIcon({ color, size = 24 }: IconProps) {
  const head = size * 0.36;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'flex-end' }}>
      <View
        style={{
          width: head,
          height: head,
          borderRadius: head / 2,
          borderWidth: 2.2,
          borderColor: color,
          marginBottom: 2,
        }}
      />
      <View
        style={{
          width: size * 0.74,
          height: size * 0.34,
          borderTopLeftRadius: size * 0.37,
          borderTopRightRadius: size * 0.37,
          borderWidth: 2.2,
          borderBottomWidth: 0,
          borderColor: color,
        }}
      />
    </View>
  );
}
