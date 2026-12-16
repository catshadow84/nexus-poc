import { Tabs } from 'expo-router';

import { Icon } from '@/components/icons';
import { font, light } from '@/lib/brand';

// The bottom bar of the guest app: Explore, Trips, NORA, Profile.
export default function GuestTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: light.accent,
        tabBarInactiveTintColor: light.muted,
        tabBarStyle: { backgroundColor: '#FFFFFF', borderTopColor: light.hairline },
        tabBarLabelStyle: { fontSize: 11, fontFamily: font.semibold },
      }}
    >
      <Tabs.Screen
        name="search"
        options={{
          title: 'Explore',
          tabBarIcon: ({ color, focused }) => (
            <Icon.Search color={color} strokeWidth={focused ? 2.2 : 1.8} />
          ),
        }}
      />
      <Tabs.Screen
        name="bookings"
        options={{
          title: 'Trips',
          tabBarIcon: ({ color, focused }) => (
            <Icon.Trips color={color} strokeWidth={focused ? 2.2 : 1.8} />
          ),
        }}
      />
      <Tabs.Screen
        name="nora"
        options={{
          title: 'NORA',
          tabBarIcon: ({ color, focused }) => (
            <Icon.Sparkle color={color} strokeWidth={focused ? 2.2 : 1.8} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, focused }) => (
            <Icon.Person color={color} strokeWidth={focused ? 2.2 : 1.8} />
          ),
        }}
      />
    </Tabs>
  );
}
