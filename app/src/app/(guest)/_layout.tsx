import { Tabs } from 'expo-router';

import { BookingsIcon, ChatIcon, PersonIcon, SearchIcon } from '@/components/tab-icons';
import { light } from '@/lib/brand';

// The bottom bar of the guest app: Explore, Bookings, NORA, Profile.
export default function GuestTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: light.navy,
        tabBarInactiveTintColor: '#8A9BAD',
        tabBarStyle: { backgroundColor: '#FFFFFF', borderTopColor: light.line },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}
    >
      <Tabs.Screen
        name="search"
        options={{ title: 'Explore', tabBarIcon: ({ color }) => <SearchIcon color={color} /> }}
      />
      <Tabs.Screen
        name="bookings"
        options={{ title: 'Bookings', tabBarIcon: ({ color }) => <BookingsIcon color={color} /> }}
      />
      <Tabs.Screen
        name="nora"
        options={{ title: 'NORA', tabBarIcon: ({ color }) => <ChatIcon color={color} /> }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Profile', tabBarIcon: ({ color }) => <PersonIcon color={color} /> }}
      />
    </Tabs>
  );
}
