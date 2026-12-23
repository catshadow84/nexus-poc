import { Tabs } from 'expo-router';

// On the website the header (site-shell.web.tsx) has the links, so there is no bottom bar.
// Tabs stay underneath so a search or a chat is still there when you come back to it.
export default function GuestPages() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={() => null}>
      <Tabs.Screen name="search" options={{ title: 'NEXUS Beirut: rooms and prices' }} />
      <Tabs.Screen name="bookings" options={{ title: 'My trips' }} />
      <Tabs.Screen name="nora" options={{ title: 'Ask NORA' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
